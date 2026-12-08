/**
 * Embedding models for on-device search (M6, D56). Each is pinned to a Hugging Face commit, and
 * every file to its size and SHA-256: `scripts/fetch-models.mjs` downloads them at build time,
 * checks them, and puts them under `public/models/`, so the app serves them from its own origin
 * (no third-party host in the CSP, and nothing about the user reaches Hugging Face).
 *
 * No imports and erasable syntax only: Node runs this file directly for the fetch script.
 */

export interface ModelFile {
  /** Path inside the model's repository. */
  readonly path: string;
  readonly bytes: number;
  readonly sha256: string;
}

export type Pooling = 'mean' | 'cls';
export type WeightsKind = 'int8' | 'fp16';

export interface EmbeddingModel {
  /** Short name used in URLs and results. */
  readonly name: string;
  /** Hugging Face repository. */
  readonly repo: string;
  /** The commit every file is taken from. */
  readonly revision: string;
  readonly license: string;
  /** Length of each embedding. */
  readonly dims: number;
  /** How token vectors become one text vector: their masked mean, or the first ([CLS]) one. */
  readonly pooling: Pooling;
  /** Put before search queries (not passages), as the model was trained. */
  readonly queryPrefix: string;
  /** Longest input in tokens, special tokens included; longer text is cut. */
  readonly maxTokens: number;
  readonly tokenizer: ModelFile;
  readonly tokenizerConfig: ModelFile;
  readonly weights: Readonly<Record<WeightsKind, ModelFile>>;
}

export const ALL_MINILM_L6_V2: EmbeddingModel = {
  name: 'all-MiniLM-L6-v2',
  repo: 'Xenova/all-MiniLM-L6-v2',
  revision: '751bff37182d3f1213fa05d7196b954e230abad9',
  license: 'Apache-2.0',
  dims: 384,
  pooling: 'mean',
  queryPrefix: '',
  maxTokens: 256,
  tokenizer: {
    path: 'tokenizer.json',
    bytes: 711_661,
    sha256: 'da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0',
  },
  tokenizerConfig: {
    path: 'tokenizer_config.json',
    bytes: 366,
    sha256: '9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3',
  },
  weights: {
    int8: {
      path: 'onnx/model_quantized.onnx',
      bytes: 22_972_370,
      sha256: 'afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1',
    },
    fp16: {
      path: 'onnx/model_fp16.onnx',
      bytes: 45_297_825,
      sha256: '2cdb5e58291813b6d6e248ed69010100246821a367fa17b1b81ae9483744533d',
    },
  },
};

export const ARCTIC_EMBED_XS: EmbeddingModel = {
  name: 'snowflake-arctic-embed-xs',
  repo: 'Snowflake/snowflake-arctic-embed-xs',
  revision: 'd8c86521100d3556476a063fc2342036d45c106f',
  license: 'Apache-2.0',
  dims: 384,
  pooling: 'cls',
  queryPrefix: 'Represent this sentence for searching relevant passages: ',
  maxTokens: 256,
  tokenizer: {
    path: 'tokenizer.json',
    bytes: 711_649,
    sha256: '91f1def9b9391fdabe028cd3f3fcc4efd34e5d1f08c3bf2de513ebb5911a1854',
  },
  tokenizerConfig: {
    path: 'tokenizer_config.json',
    bytes: 1_433,
    sha256: '9ca59277519f6e3692c8685e26b94d4afca2d5438deff66483db495e48735810',
  },
  weights: {
    int8: {
      path: 'onnx/model_quantized.onnx',
      bytes: 22_972_992,
      sha256: 'e6aa5e656466a73d7c3111e9a3378bd13e5b93af30eaac2b3f13fd56692589a1',
    },
    fp16: {
      path: 'onnx/model_fp16.onnx',
      bytes: 45_297_886,
      sha256: '7ada3139e0a5af010c5e810cbb1dcda277d30fe969fe98231943b84fb0704172',
    },
  },
};

/** The candidates the M6 spike measured (bench/results). */
export const CANDIDATE_MODELS: readonly EmbeddingModel[] = [ALL_MINILM_L6_V2, ARCTIC_EMBED_XS];

/** Where the app serves a model's file: versioned by commit, so it can be cached for good. */
export function modelFileUrl(model: EmbeddingModel, file: ModelFile): string {
  return `/models/${model.name}/${model.revision.slice(0, 12)}/${file.path}`;
}

/**
 * The model search uses (the M6 spike, D56): arctic-embed-xs retrieves markedly better than
 * all-MiniLM-L6-v2 at the same size (the publishers' MTEB retrieval scores), for somewhat slower
 * embedding (bench/results/embedding-spike-*).
 */
export const SEARCH_MODEL: EmbeddingModel = ARCTIC_EMBED_XS;

/** The weights shipped for it: the first is what the app loads. */
export const SEARCH_WEIGHTS: readonly WeightsKind[] = ['int8'];

/**
 * Where it runs (D56): WebAssembly. Measured on an integrated GPU, WebGPU (with fp16 weights) only
 * embedded long batches faster, while its queries were slower and its first visit downloaded about
 * 2.5 times as much; with int8 weights it was slower at everything. `auto` (WebGPU when there is an
 * adapter) stays available to the benchmark.
 */
export const SEARCH_DEVICE = 'wasm' as const;
