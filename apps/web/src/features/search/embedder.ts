import { Tokenizer } from '@huggingface/tokenizers';
import type * as Ort from 'onnxruntime-web';
import { encodeBatch, poolEmbeddings } from './embed.ts';
import { modelFileUrl, type EmbeddingModel, type ModelFile, type WeightsKind } from './models.ts';

/**
 * The on-device embedder (M6, D56), run inside the search worker: tokenizer and ONNX model from
 * this origin, executed by onnxruntime-web on WebGPU when the browser has an adapter, otherwise
 * on WebAssembly (CPU). Only the runtime that will be used is downloaded: the WebGPU build's
 * WebAssembly is twice the size of the CPU-only one.
 */

export type Device = 'webgpu' | 'wasm';
export type TextKind = 'query' | 'passage';

export interface LoadStats {
  /** Bytes of tokenizer and model files fetched (the runtime's own files not included). */
  readonly modelBytes: number;
  readonly runtimeMs: number;
  readonly filesMs: number;
  readonly sessionMs: number;
  readonly totalMs: number;
}

export interface Embedder {
  readonly device: Device;
  readonly model: EmbeddingModel;
  readonly weights: WeightsKind;
  readonly stats: LoadStats;
  /** One unit-length vector per text. Queries get the model's query prefix. */
  embed(texts: readonly string[], kind: TextKind): Promise<Float32Array[]>;
  dispose(): Promise<void>;
}

/** Texts per model run: bounds the memory one run takes. */
const BATCH_SIZE = 16;

interface GpuLike {
  requestAdapter(): Promise<unknown>;
}

/** Whether this browser offers a WebGPU adapter (none in some browsers, VMs and headless shells). */
export async function hasWebGPU(): Promise<boolean> {
  const gpu = (globalThis.navigator as { gpu?: GpuLike } | undefined)?.gpu;
  if (gpu === undefined) return false;
  try {
    return (await gpu.requestAdapter()) !== null;
  } catch {
    return false;
  }
}

function loadRuntime(device: Device): Promise<typeof Ort> {
  return device === 'webgpu' ? import('onnxruntime-web/webgpu') : import('onnxruntime-web/wasm');
}

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
  return response.arrayBuffer();
}

async function fetchJson(url: string): Promise<{ json: object; bytes: number }> {
  const bytes = await fetchBytes(url);
  return { json: JSON.parse(new TextDecoder().decode(bytes)) as object, bytes: bytes.byteLength };
}

/** IEEE 754 half precision to single, for models whose output is float16. */
export function float16ToFloat32(half: Uint16Array): Float32Array {
  const out = new Float32Array(half.length);
  for (let i = 0; i < half.length; i += 1) {
    const h = half[i] ?? 0;
    const sign = h & 0x8000 ? -1 : 1;
    const exponent = (h >> 10) & 0x1f;
    const fraction = h & 0x3ff;
    if (exponent === 0) out[i] = sign * 2 ** -14 * (fraction / 1024);
    else if (exponent === 0x1f) out[i] = fraction === 0 ? sign * Infinity : NaN;
    else out[i] = sign * 2 ** (exponent - 15) * (1 + fraction / 1024);
  }
  return out;
}

function hiddenState(tensor: Ort.Tensor): Float32Array {
  if (tensor.type === 'float32') return tensor.data as Float32Array;
  if (tensor.type === 'float16') {
    const data = tensor.data as ArrayBufferView;
    return float16ToFloat32(new Uint16Array(data.buffer, data.byteOffset, data.byteLength / 2));
  }
  throw new Error(`unexpected model output type ${tensor.type}`);
}

export async function createEmbedder(options: {
  model: EmbeddingModel;
  weights: WeightsKind;
  device: Device | 'auto';
}): Promise<Embedder> {
  const { model, weights } = options;
  const start = performance.now();
  const device: Device =
    options.device === 'auto' ? ((await hasWebGPU()) ? 'webgpu' : 'wasm') : options.device;

  const ort = await loadRuntime(device);
  // No cross-origin isolation, so no shared memory for threads: one thread, said explicitly.
  ort.env.wasm.numThreads = 1;
  // Warnings (such as quantized nodes left to the CPU under WebGPU) are expected; errors still show.
  ort.env.logLevel = 'error';
  const runtimeDone = performance.now();

  const file = (spec: ModelFile) => modelFileUrl(model, spec);
  const [tokenizerFile, configFile, weightsFile] = await Promise.all([
    fetchJson(file(model.tokenizer)),
    fetchJson(file(model.tokenizerConfig)),
    fetchBytes(file(model.weights[weights])),
  ]);
  const tokenizer = new Tokenizer(tokenizerFile.json, configFile.json);
  const filesDone = performance.now();

  const session = await ort.InferenceSession.create(new Uint8Array(weightsFile), {
    executionProviders: [device],
    graphOptimizationLevel: 'all',
  });
  const done = performance.now();

  const stats: LoadStats = {
    modelBytes: tokenizerFile.bytes + configFile.bytes + weightsFile.byteLength,
    runtimeMs: runtimeDone - start,
    filesMs: filesDone - runtimeDone,
    sessionMs: done - filesDone,
    totalMs: done - start,
  };

  async function run(texts: readonly string[]): Promise<Float32Array[]> {
    const encoded = encodeBatch(tokenizer, texts, model.maxTokens);
    const shape = [encoded.batch, encoded.length];
    const inputs: Record<string, BigInt64Array> = {
      input_ids: encoded.inputIds,
      attention_mask: encoded.attentionMask,
      token_type_ids: encoded.tokenTypeIds,
    };
    const feeds: Record<string, Ort.Tensor> = {};
    for (const name of session.inputNames) {
      const data = inputs[name];
      if (data === undefined) throw new Error(`the model wants an input named ${name}`);
      feeds[name] = new ort.Tensor('int64', data, shape);
    }
    const outputs = await session.run(feeds);
    const output = outputs['last_hidden_state'] ?? outputs[session.outputNames[0] ?? ''];
    if (output === undefined) throw new Error('the model gave no hidden state');
    try {
      return poolEmbeddings(hiddenState(output), encoded, model.dims, model.pooling);
    } finally {
      for (const tensor of Object.values(outputs)) tensor.dispose();
    }
  }

  return {
    device,
    model,
    weights,
    stats,
    async embed(texts, kind) {
      const prefixed = kind === 'query' ? texts.map((text) => model.queryPrefix + text) : texts;
      const vectors: Float32Array[] = [];
      for (let i = 0; i < prefixed.length; i += BATCH_SIZE) {
        vectors.push(...(await run(prefixed.slice(i, i + BATCH_SIZE))));
      }
      return vectors;
    },
    dispose: () => session.release(),
  };
}
