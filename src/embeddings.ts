import type { EmbedOptions, Embeddings } from 'react-native-rag';
import RNFS from 'react-native-fs';
import { Context, openModel, paths } from './local';

export class LlamaEmbeddings implements Embeddings {
  private model?: Context;
  private nomic = false;

  async load(): Promise<this> {
    if (!this.model) {
      this.nomic =
        (await RNFS.exists(paths.embeddingMeta)) &&
        /nomic/i.test(await RNFS.readFile(paths.embeddingMeta, 'utf8'));
      this.model = await openModel('embedding');
    }
    return this;
  }

  async unload(): Promise<void> {
    const model = this.model;
    this.model = undefined;
    if (model) await model.release();
  }

  async embed(text: string, options?: EmbedOptions): Promise<number[]> {
    if (!this.model) throw new Error('Embedding model is not loaded.');
    const prefix = this.nomic
      ? options?.kind === 'query'
        ? 'search_query: '
        : 'search_document: '
      : '';
    const { embedding } = await this.model.embedding(prefix + text);
    if (!embedding.length)
      throw new Error('The model returned an empty embedding.');
    return embedding;
  }
}
