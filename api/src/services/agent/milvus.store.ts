import { BaseStore, type Item, type SearchItem, type Operation, type OperationResults, type GetOperation, type SearchOperation, type PutOperation, type ListNamespacesOperation } from "@langchain/langgraph-checkpoint";
import { MilvusClient, DataType } from "@zilliz/milvus2-sdk-node";
import dotenv from "dotenv";
dotenv.config();

const COLLECTION = process.env.MILVUS_COLLECTION!;
const DIM = 4;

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
          { name: "vec", data_type: DataType.FloatVector, dim: DIM },
        ],
      });
      await this.client.createIndex({ collection_name: COLLECTION, field_name: "vec", index_type: "FLAT", metric_type: "L2" });
    }
    await this.client.loadCollection({ collection_name: COLLECTION });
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
      await this.client.insert({ collection_name: COLLECTION, data: [{ id, ns: this.nsStr(op.namespace), item_key: op.key, payload: JSON.stringify(op.value), created_at: now, updated_at: now, vec: Array(DIM).fill(0) }] });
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
    const res = await this.client.query({ collection_name: COLLECTION, filter: `id like "%"`, output_fields: ["ns"], limit: op.limit + op.offset });
    const unique = [...new Set((res.data ?? []).map((r: any) => r.ns as string))];
    return unique.slice(op.offset, op.offset + op.limit).map((ns) => this.nsArr(ns));
  }
}

