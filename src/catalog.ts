import type { ModelKind } from './local';

export type StarterModel = {
  fileName: string;
  label: string;
  license: string;
  size: number;
  url: string;
};

export const starterModels: Record<ModelKind, StarterModel> = {
  chat: {
    fileName: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
    label: 'Qwen2.5 1.5B Instruct',
    license: 'Apache 2.0',
    size: 1_117_320_736,
    url: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/91cad51170dc346986eccefdc2dd33a9da36ead9/qwen2.5-1.5b-instruct-q4_k_m.gguf',
  },
  embedding: {
    fileName: 'nomic-embed-text-v1.5.Q8_0.gguf',
    label: 'Nomic Embed Text v1.5',
    license: 'Apache 2.0',
    size: 146_146_432,
    url: 'https://huggingface.co/nomic-ai/nomic-embed-text-v1.5-GGUF/resolve/0188c9bf409793f810680a5a431e7b899c46104c/nomic-embed-text-v1.5.Q8_0.gguf',
  },
};
