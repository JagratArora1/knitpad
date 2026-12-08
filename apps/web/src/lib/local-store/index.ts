export {
  createLocalStore,
  indexeddbPersistence,
  type DocHandle,
  type LocalStore,
  type LocalStoreOptions,
  type OpenOptions,
  type Persistence,
  type PersistenceFactory,
} from './local-store.ts';
export { useLocalStore } from './local-store-context.ts';
export { LocalStoreProvider } from './local-store-provider.tsx';
export { useYDoc, type YDocState } from './use-y-doc.ts';
