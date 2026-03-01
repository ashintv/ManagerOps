import { BaseStore, type Item, type SearchItem, type Operation, type OperationResults, type GetOperation, type SearchOperation, type PutOperation, type ListNamespacesOperation } from "@langchain/langgraph-checkpoint";
import { MilvusClient, DataType } from "@zilliz/milvus2-sdk-node";
import { OllamaEmbeddings } from "@langchain/ollama";
import { randomUUID } from "crypto";
import dotenv from "dotenv";
dotenv.config();

const COLLECTION = process.env.MILVUS_COLLECTION!;

// ─── Document collection (separate from agent store) ─────────────────────────
const DOC_COLLECTION = `${process.env.MILVUS_COLLECTION!}_docs`;

/** Embedding dimension for nomic-embed-text */
const EMBED_DIM = 768;

/** Agent store vector dim (kept at 4 — zero vectors, used for key-value store only) */
const STORE_DIM = 4;

/** Characters per chunk (≈ 500 tokens) */
const CHUNK_SIZE = 2000;

/** Overlap between consecutive chunks */
const CHUNK_OVERLAP = 200;

// ─── Embeddings client ────────────────────────────────────────────────────────
const embeddings = new OllamaEmbeddings({
  model: "nomic-embed-text",
  baseUrl: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434",
});

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Split text into overlapping chunks */
function chunkText(text: string, size = CHUNK_SIZE, overlap = CHUNK_OVERLAP): string[] {
  const chunks: string[] = [];
  let start = 0;
  while (start < text.length) {
    chunks.push(text.slice(start, start + size));
    start += size - overlap;
  }
  return chunks;
}

export class MilvusStore extends BaseStore {
  private client: MilvusClient;
  public ready: Promise<void>;

  constructor() {
    super();
    const address = process.env.MILVUS_ADDRESS!;
    const username = process.env.MILVUS_USERNAME!;
    const password = process.env.MILVUS_PASSWORD!;
    this.client = new MilvusClient(
      username ? { address, username, password } : address
    );
    this.ready = this._init();
  }

  private async _init() {
    // ── Agent key-value store collection ──────────────────────────────────────
    const { value: exists } = await this.client.hasCollection({ collection_name: COLLECTION });
    if (!exists) {
      await this.client.createCollection({
        collection_name: COLLECTION,
        fields: [
          { name: "id", data_type: DataType.VarChar, is_primary_key: true, max_length: 512 },
          { name: "ns", data_type: DataType.VarChar, max_length: 1024 },
          { name: "item_key", data_type: DataType.VarChar, max_length: 512 },
          { name: "payload", data_type: DataType.VarChar, max_length: 65535 },
          { name: "created_at", data_type: DataType.VarChar, max_length: 64 },
          { name: "updated_at", data_type: DataType.VarChar, max_length: 64 },
          { name: "vec", data_type: DataType.FloatVector, dim: STORE_DIM },
        ],
      });
      await this.client.createIndex({ collection_name: COLLECTION, field_name: "vec", index_type: "FLAT", metric_type: "L2" });
    }
    await this.client.loadCollection({ collection_name: COLLECTION });

    // ── Document vector store collection ──────────────────────────────────────
    const { value: docExists } = await this.client.hasCollection({ collection_name: DOC_COLLECTION });
    if (!docExists) {
      await this.client.createCollection({
        collection_name: DOC_COLLECTION,
        fields: [
          /** Unique chunk ID: <docId>/<chunkIndex> */
          { name: "id",         data_type: DataType.VarChar, is_primary_key: true, max_length: 512 },
          /** Parent document ID (UUID) */
          { name: "doc_id",     data_type: DataType.VarChar, max_length: 128 },
          /** Slack channel this document belongs to */
          { name: "channel_id", data_type: DataType.VarChar, max_length: 128 },
          /** Original filename / title */
          { name: "filename",   data_type: DataType.VarChar, max_length: 512 },
          /** Zero-based chunk index within the document */
          { name: "chunk_idx",  data_type: DataType.Int32 },
          /** Raw text of this chunk */
          { name: "text",       data_type: DataType.VarChar, max_length: 65535 },
          /** ISO-8601 ingestion timestamp */
          { name: "ingested_at",data_type: DataType.VarChar, max_length: 64 },
          /** Semantic embedding vector */
          { name: "vec",        data_type: DataType.FloatVector, dim: EMBED_DIM },
        ],
      });
      await this.client.createIndex({
        collection_name: DOC_COLLECTION,
        field_name: "vec",
        index_type: "IVF_FLAT",
        metric_type: "COSINE",
        params: { nlist: 128 },
      });
    }
    await this.client.loadCollection({ collection_name: DOC_COLLECTION });
  }

  private id(ns: string[], key: string) { return [...ns, key].join("/"); }
  private nsStr(ns: string[]) { return ns.join("/"); }
  private nsArr(ns: string) { return ns.split("/"); }
  private toItem(r: any): Item {
    return { namespace: this.nsArr(r.ns), key: r.item_key, value: JSON.parse(r.payload), createdAt: new Date(r.created_at), updatedAt: new Date(r.updated_at) };
  }

  async batch<Op extends Operation[]>(ops: Op): Promise<OperationResults<Op>> {
    await this.ready;
    const results: any[] = [];
    for (const op of ops) {
      if ("value" in op)                                          results.push(await this._put(op as PutOperation));
      else if ("key" in op)                                       results.push(await this._get(op as GetOperation));
      else if ("namespacePrefix" in op)                           results.push(await this._search(op as SearchOperation));
      else                                                        results.push(await this._listNs(op as ListNamespacesOperation));
    }
    return results as OperationResults<Op>;
  }

  private async _put(op: PutOperation) {
    const id = this.id(op.namespace, op.key);
    await this.client.delete({ collection_name: COLLECTION, filter: `id == "${id}"` });
    if (op.value !== null) {
      const now = new Date().toISOString();
      await this.client.insert({ collection_name: COLLECTION, data: [{ id, ns: this.nsStr(op.namespace), item_key: op.key, payload: JSON.stringify(op.value), created_at: now, updated_at: now, vec: Array(STORE_DIM).fill(0) }] });
    }
  }

  private async _get(op: GetOperation): Promise<Item | null> {
    const res = await this.client.query({ collection_name: COLLECTION, filter: `id == "${this.id(op.namespace, op.key)}"`, output_fields: ["id","ns","item_key","payload","created_at","updated_at"], limit: 1 });
    return res.data?.[0] ? this.toItem(res.data[0]) : null;
  }

  private async _search(op: SearchOperation): Promise<SearchItem[]> {
    const prefix = this.nsStr(op.namespacePrefix);
    const res = await this.client.query({ collection_name: COLLECTION, filter: prefix ? `ns like "${prefix}%"` : `id like "%"`, output_fields: ["id","ns","item_key","payload","created_at","updated_at"], limit: (op.limit ?? 10) + (op.offset ?? 0) });
    return (res.data ?? []).slice(op.offset ?? 0).map((r: any) => this.toItem(r) as SearchItem);
  }

  private async _listNs(op: ListNamespacesOperation): Promise<string[][]> {
    const limit  = op.limit  ?? 100;
    const offset = op.offset ?? 0;
    const res = await this.client.query({
      collection_name: COLLECTION,
      filter: `id like "%"`,
      output_fields: ["ns"],
      limit: limit + offset,
    });
    const unique = [...new Set((res.data ?? []).map((r: any) => r.ns as string))];
    return unique.slice(offset, offset + limit).map((ns) => this.nsArr(ns));
  }

  // ─── Document Ingestion ────────────────────────────────────────────────────

  /**
   * Ingest a plain-text or markdown document into the vector store.
   *
   * @param text      Full document content (markdown / plain text)
   * @param filename  Original filename or title (e.g. "README.md")
   * @param channelId Slack channel ID this document is associated with
   * @returns         The generated document ID (UUID) — store this on the frontend
   */
  async ingestDocument(text: string, filename: string, channelId: string): Promise<string> {
    await this.ready;

    const docId = randomUUID();
    const ingestedAt = new Date().toISOString();
    const chunks = chunkText(text);

    console.log(`[MilvusStore] Ingesting "${filename}" → docId=${docId}, ${chunks.length} chunk(s)`);

    // Embed all chunks in one batch call
    const vectors = await embeddings.embedDocuments(chunks);

    const rows = chunks.map((chunk, idx) => ({
      id:          `${docId}/${idx}`,
      doc_id:      docId,
      channel_id:  channelId,
      filename,
      chunk_idx:   idx,
      text:        chunk,
      ingested_at: ingestedAt,
      vec:         vectors[idx],
    }));

    await this.client.insert({ collection_name: DOC_COLLECTION, data: rows });
    console.log(`[MilvusStore] ✔ Inserted ${rows.length} chunk(s) for docId=${docId}`);

    return docId;
  }

  /**
   * Semantic search over ingested documents.
   *
   * @param query     Natural-language query string
   * @param channelId Optional — restrict results to a specific Slack channel
   * @param topK      Number of results to return (default 5)
   * @returns         Array of matching chunks with metadata
   */
  async searchDocuments(
    query: string,
    channelId?: string,
    topK = 5
  ): Promise<Array<{ docId: string; filename: string; chunkIdx: number; text: string; score: number }>> {
    await this.ready;

    const queryVecs = await embeddings.embedDocuments([query]);
    const queryVec = queryVecs[0];
    if (!queryVec) throw new Error("[MilvusStore] Failed to embed query");

    const filter = channelId ? `channel_id == "${channelId}"` : undefined;

    const res = await this.client.search({
      collection_name: DOC_COLLECTION,
      data: [queryVec],
      anns_field: "vec",
      params: { nprobe: 16 },
      limit: topK,
      output_fields: ["doc_id", "filename", "chunk_idx", "text"],
      ...(filter ? { filter } : {}),
    });

    return (res.results ?? []).map((r: any) => ({
      docId:    r.doc_id,
      filename: r.filename,
      chunkIdx: r.chunk_idx,
      text:     r.text,
      score:    r.score,
    }));
  }
}

