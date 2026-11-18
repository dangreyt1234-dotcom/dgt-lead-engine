import { open } from "node:fs/promises";
import { inflateSync } from "node:zlib";
import { PbfReader } from "pbf";

/** One tagged OpenStreetMap node or way, shaped like a row of the normalized OSM CSV the importer already understands. */
export type OsmRow = Record<string, string>;

const BUSINESS_KEYS = ["shop", "amenity", "office", "craft", "tourism", "leisure", "healthcare", "industrial"];
const MAX_BLOB = 64 * 1024 * 1024;

type Block = { strings: string[]; groups: Uint8Array[] };

function readBlock(buf: Uint8Array): Block {
  const block: Block = { strings: [], groups: [] };
  new PbfReader(buf).readFields((tag, b: Block, pbf) => {
    if (tag === 1) pbf.readMessage((t, _r: null, p) => { if (t === 1) b.strings.push(Buffer.from(p.readBytes()).toString("utf8")); else p.skip(p.type); }, null);
    else if (tag === 2) b.groups.push(pbf.readBytes());
    else pbf.skip(pbf.type);
  }, block);
  return block;
}

function usable(tags: Record<string, string>): boolean {
  return Boolean(tags["name"]) && BUSINESS_KEYS.some((key) => tags[key]);
}

function* readGroup(group: Uint8Array, strings: string[]): Generator<OsmRow> {
  const nodes: Array<{ id: number; keys: number[]; vals: number[] }> = [];
  const ways: Array<{ id: number; keys: number[]; vals: number[] }> = [];
  const dense: Array<{ ids: number[]; kv: number[] }> = [];
  new PbfReader(group).readFields((tag, _r: null, pbf) => {
    if (tag === 1) nodes.push(pbf.readMessage((t, n: { id: number; keys: number[]; vals: number[] }, p) => {
      if (t === 1) n.id = p.readSVarint(); else if (t === 2) p.readPackedVarint(n.keys); else if (t === 3) p.readPackedVarint(n.vals); else p.skip(p.type);
    }, { id: 0, keys: [], vals: [] }));
    else if (tag === 2) dense.push(pbf.readMessage((t, d: { ids: number[]; kv: number[] }, p) => {
      if (t === 1) p.readPackedSVarint(d.ids); else if (t === 10) p.readPackedVarint(d.kv); else p.skip(p.type);
    }, { ids: [], kv: [] }));
    else if (tag === 3) ways.push(pbf.readMessage((t, w: { id: number; keys: number[]; vals: number[] }, p) => {
      if (t === 1) w.id = p.readVarint(); else if (t === 2) p.readPackedVarint(w.keys); else if (t === 3) p.readPackedVarint(w.vals); else p.skip(p.type);
    }, { id: 0, keys: [], vals: [] }));
    else pbf.skip(pbf.type);
  }, null);

  const emit = (type: "node" | "way", id: number, tags: Record<string, string>): OsmRow | null =>
    usable(tags) ? { ...tags, "@type": type, "@id": `${type}/${id}` } : null;

  for (const n of nodes) {
    const tags: Record<string, string> = {};
    n.keys.forEach((k, i) => { tags[strings[k] ?? ""] = strings[n.vals[i] ?? 0] ?? ""; });
    const row = emit("node", n.id, tags); if (row) yield row;
  }
  for (const d of dense) {
    let id = 0, cursor = 0;
    for (const delta of d.ids) {
      id += delta;
      const tags: Record<string, string> = {};
      while (cursor < d.kv.length && d.kv[cursor] !== 0) { tags[strings[d.kv[cursor]!] ?? ""] = strings[d.kv[cursor + 1]!] ?? ""; cursor += 2; }
      cursor++; // 0 terminates this node's tags (dense nodes with no tags still have the terminator)
      const row = emit("node", id, tags); if (row) yield row;
    }
  }
  for (const w of ways) {
    const tags: Record<string, string> = {};
    w.keys.forEach((k, i) => { tags[strings[k] ?? ""] = strings[w.vals[i] ?? 0] ?? ""; });
    const row = emit("way", w.id, tags); if (row) yield row;
  }
}

/** Streams named business-like nodes and ways out of an .osm.pbf file, one block at a time (memory stays small). */
export async function* readOsmPbf(path: string): AsyncGenerator<OsmRow> {
  const file = await open(path, "r");
  try {
    let offset = 0;
    const size = (await file.stat()).size;
    const read = async (length: number) => {
      if (length < 0 || length > MAX_BLOB || offset + length > size) throw new Error("This does not look like a valid .osm.pbf file (it is damaged or cut short).");
      const buf = Buffer.alloc(length);
      if (length) await file.read(buf, 0, length, offset);
      offset += length;
      return buf;
    };
    while (offset < size) {
      const headerLength = (await read(4)).readUInt32BE(0);
      const header = { type: "", dataSize: 0 };
      new PbfReader(await read(headerLength)).readFields((tag, h: typeof header, pbf) => {
        if (tag === 1) h.type = pbf.readString(); else if (tag === 3) h.dataSize = pbf.readVarint(); else pbf.skip(pbf.type);
      }, header);
      const blobBytes = await read(header.dataSize);
      if (header.type !== "OSMData") continue;
      const blob: { raw?: Uint8Array; zlib?: Uint8Array } = {};
      new PbfReader(blobBytes).readFields((tag, b: typeof blob, pbf) => {
        if (tag === 1) b.raw = pbf.readBytes(); else if (tag === 3) b.zlib = pbf.readBytes(); else pbf.skip(pbf.type);
      }, blob);
      const data = blob.raw ?? (blob.zlib ? inflateSync(blob.zlib) : null);
      if (!data) throw new Error("This .osm.pbf file uses a compression type that is not supported.");
      const block = readBlock(data);
      for (const group of block.groups) yield* readGroup(group, block.strings);
    }
  } finally { await file.close(); }
}
