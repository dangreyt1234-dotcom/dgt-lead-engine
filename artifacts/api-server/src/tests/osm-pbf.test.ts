import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { PbfWriter } from "pbf";
import { readOsmPbf } from "../cli/osm-pbf";
import { parseCompany } from "../cli/import-source-data";

function fileBlock(type: string, payload: Uint8Array, compress: boolean) {
  const blob = new PbfWriter();
  if (compress) { blob.writeVarintField(2, payload.length); blob.writeBytesField(3, deflateSync(payload)); } else blob.writeBytesField(1, payload);
  const blobBytes = blob.finish();
  const header = new PbfWriter(); header.writeStringField(1, type); header.writeVarintField(3, blobBytes.length);
  const headerBytes = header.finish();
  const len = Buffer.alloc(4); len.writeUInt32BE(headerBytes.length);
  return Buffer.concat([len, headerBytes, blobBytes]);
}

function sample(compress: boolean) {
  const strings = ["", "name", "Harbour Hotel", "tourism", "hotel", "addr:city", "Bristol", "website", "https://harbour.example", "amenity", "bench", "Cafe Nero", "cafe", "email", "info@nero.example"];
  const block = new PbfWriter();
  block.writeMessage(1, (_o, p) => { for (const s of strings) p.writeBytesField(1, Buffer.from(s)); }, null);
  block.writeMessage(2, (_o, g) => {
    // dense nodes: id 100 (hotel, 3 tags), id 101 (bench, no name -> skipped), id 105 (untagged)
    g.writeMessage(2, (_o2, d) => {
      d.writePackedSVarint(1, [100, 1, 4]);
      d.writePackedVarint(10, [1, 2, 3, 4, 5, 6, 7, 8, 0, 9, 10, 0, 0]);
    }, null);
    // way 500: cafe with email
    g.writeMessage(3, (_o3, w) => {
      w.writeVarintField(1, 500);
      w.writePackedVarint(2, [1, 9, 13]); w.writePackedVarint(3, [11, 12, 14]);
    }, null);
  }, null);
  return Buffer.concat([fileBlock("OSMHeader", new Uint8Array([8, 1]), false), fileBlock("OSMData", block.finish(), compress)]);
}

for (const compress of [true, false]) {
  test(`reads named business nodes and ways from a pbf file (zlib=${compress}) and the importer accepts them`, async () => {
    const dir = await mkdtemp(join(tmpdir(), "pbf-"));
    try {
      const path = join(dir, "x.osm.pbf");
      await writeFile(path, sample(compress));
      const rows: Record<string, string>[] = [];
      for await (const r of readOsmPbf(path)) rows.push(r);
      assert.equal(rows.length, 2);
      assert.equal(rows[0]!["@id"], "node/100");
      assert.equal(rows[0]!["addr:city"], "Bristol");
      assert.equal(rows[1]!["@id"], "way/500");
      const hotel = parseCompany("osm", rows[0]!, "2026-11", "GB")!;
      assert.equal(hotel.company, "Harbour Hotel");
      assert.equal(hotel.website, "https://harbour.example/");
      assert.equal(hotel.sourceUrl, "https://www.openstreetmap.org/node/100");
      assert.equal(parseCompany("osm", rows[1]!, "2026-11", "GB")!.email, "info@nero.example");
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
}

test("a damaged pbf file gives a clear error", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pbf-"));
  try {
    const path = join(dir, "bad.osm.pbf");
    await writeFile(path, Buffer.from([0, 0, 1, 0, 9, 9]));
    await assert.rejects(async () => { for await (const _ of readOsmPbf(path)) { /* drain */ } }, /valid .osm.pbf/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
