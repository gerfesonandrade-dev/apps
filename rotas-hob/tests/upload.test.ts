import { gzipSync } from 'node:zlib';
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { MAX_UNPACKED_BYTES, MAX_ZIP_ENTRIES, unpackUpload, UploadError } from '@/lib/import/upload';

const KML = '<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>x</name></Document></kml>';
const buf = (s: string) => Buffer.from(s, 'utf8');

describe('upload: formatos aceitos', () => {
  it('KML solto, com BOM', () => {
    const r = unpackUpload('a.kml', buf('﻿' + KML));
    expect(r.kmls).toEqual([{ name: 'a.kml', xml: KML }]);
  });
  it('KML em gzip (o navegador comprime antes de enviar)', () => {
    const r = unpackUpload('a.kml', gzipSync(buf(KML)), { gzip: true });
    expect(r.kmls[0]!.xml).toBe(KML);
    expect(Buffer.from(r.raw).toString()).toBe(KML);   // o hash do lote é do conteúdo, não do gzip
  });
  it('gzip é reconhecido mesmo sem o aviso', () => {
    expect(unpackUpload('a.kml', gzipSync(buf(KML))).kmls).toHaveLength(1);
  });
  it('ZIP/KMZ: só os .kml são lidos, em qualquer pasta', () => {
    const zip = zipSync({ 'doc.kml': strToU8(KML), 'sub/outra.KML': strToU8(KML), 'foto.png': strToU8('não é lido') });
    expect(unpackUpload('x.kmz', zip).kmls.map((k) => k.name).sort()).toEqual(['doc.kml', 'sub/outra.KML']);
  });
  it('ZIP sem KML', () => {
    expect(() => unpackUpload('x.zip', zipSync({ 'a.txt': strToU8('oi') }))).toThrow(/nenhum arquivo \.kml/);
  });
});

describe('upload: defesas', () => {
  it('arquivo que não é KML', () => {
    expect(() => unpackUpload('a.kml', buf('<html></html>'))).toThrow(/não parece um arquivo de rotas ou de produtores/);
    expect(() => unpackUpload('a.kml', buf(''))).toThrow(UploadError);
    expect(() => unpackUpload('a.kml', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]))).toThrow(UploadError);
  });
  it('DOCTYPE/ENTITY (XXE, billion laughs) é recusado, também dentro do ZIP', () => {
    const evil = '<?xml version="1.0"?><!DOCTYPE kml [<!ENTITY a "x">]><kml><Document/></kml>';
    expect(() => unpackUpload('a.kml', buf(evil))).toThrow(/DOCTYPE/);
    expect(() => unpackUpload('a.zip', zipSync({ 'a.kml': strToU8(evil) }))).toThrow(/DOCTYPE/);
  });
  it('nome de arquivo no ZIP com caminho fora da pasta', () => {
    expect(() => unpackUpload('a.zip', zipSync({ '../fora.kml': strToU8(KML) }))).toThrow(/nome inválido/);
    expect(() => unpackUpload('a.zip', zipSync({ '/abs.kml': strToU8(KML) }))).toThrow(/nome inválido/);
  });
  it('ZIP com arquivos demais', () => {
    const files: Record<string, Uint8Array> = {};
    for (let i = 0; i <= MAX_ZIP_ENTRIES; i++) files[`f${i}.kml`] = strToU8(KML);
    expect(() => unpackUpload('a.zip', zipSync(files))).toThrow(/arquivos demais/);
  });
  it('ZIP bomba: pouco comprimido, enorme descompactado', () => {
    const big = new Uint8Array(MAX_UNPACKED_BYTES + 1024 * 1024).fill(32);
    const zip = zipSync({ 'bomba.kml': big }, { level: 9 });
    expect(zip.length).toBeLessThan(200_000);
    expect(() => unpackUpload('a.zip', zip)).toThrow(/grande demais/);
  });
  it('gzip bomba', () => {
    const gz = gzipSync(Buffer.alloc(MAX_UNPACKED_BYTES + 1024 * 1024, 32));
    expect(() => unpackUpload('a.kml', gz, { gzip: true })).toThrow(/corrompido ou é grande demais/);
  });
  it('gzip corrompido e ZIP corrompido', () => {
    expect(() => unpackUpload('a.kml', Buffer.from([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 1, 2, 3]), { gzip: true })).toThrow(UploadError);
    const zip = zipSync({ 'a.kml': strToU8(KML) });
    expect(() => unpackUpload('a.zip', zip.slice(0, 40))).toThrow(UploadError);
  });
});
