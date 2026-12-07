// Leitura do arquivo enviado pelo painel: KML solto, KMZ/ZIP com KML dentro, e qualquer um deles
// comprimido em gzip pelo navegador (o corpo de uma requisição na Vercel é limitado a 4,5 MB e
// o KML de rotas tem uns 5,6 MB; em gzip cai para uma fração disso).
// Tudo aqui é defesa de entrada: limite de tamanho, de arquivos e de bytes descompactados.
import { gunzipSync } from 'node:zlib';
import { Unzip, UnzipInflate, UnzipPassThrough } from 'fflate';
import { decodeText } from '../csv/parse';
import { looksLikeProducerCsv } from './producer-csv';
import { assertSafeXml, isSafeEntryName, MAX_KML_BYTES, UnsafeXmlError } from '../kml/safe';

export class UploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UploadError';
  }
}

/** Corpo máximo aceito na requisição (limite de 4,5 MB da Vercel, com folga). */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
/** Máximo depois de descompactar (gzip ou ZIP). */
export const MAX_UNPACKED_BYTES = 3 * MAX_KML_BYTES;
export const MAX_ZIP_ENTRIES = 5000;

const isZip = (b: Uint8Array) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5) && (b[3] === 4 || b[3] === 6);
const isGzip = (b: Uint8Array) => b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;

export interface UnpackedKml {
  name: string;
  xml: string;
}

function unzipKmls(bytes: Uint8Array): UnpackedKml[] {
  const out: UnpackedKml[] = [];
  let entries = 0;
  let total = 0;
  let failure: UploadError | undefined;
  const fail = (m: string) => {
    failure ??= new UploadError(m);
  };
  const uz = new Unzip((file) => {
    entries += 1;
    if (entries > MAX_ZIP_ENTRIES) return fail('O ZIP tem arquivos demais.');
    if (!isSafeEntryName(file.name)) return fail('O ZIP tem um arquivo com nome inválido.');
    if (file.name.endsWith('/') || !/\.kml$/i.test(file.name)) return; // só KML interessa; o resto nem é lido
    const chunks: Uint8Array[] = [];
    file.ondata = (err, chunk, final) => {
      if (err) return fail('O ZIP está corrompido.');
      total += chunk.length;
      if (total > MAX_UNPACKED_BYTES) {
        file.terminate();
        return fail('O ZIP é grande demais depois de descompactado.');
      }
      chunks.push(chunk);
      if (final) out.push({ name: file.name, xml: Buffer.concat(chunks).toString('utf8') });
    };
    file.start();
  });
  uz.register(UnzipInflate);
  uz.register(UnzipPassThrough);
  try {
    // Em pedaços: empurrar o ZIP inteiro de uma vez estoura a pilha da biblioteca com milhares de arquivos pequenos.
    const CHUNK = 64 * 1024;
    for (let off = 0; off < bytes.length; off += CHUNK) {
      uz.push(bytes.subarray(off, Math.min(off + CHUNK, bytes.length)), off + CHUNK >= bytes.length);
      if (failure) break;
    }
  } catch {
    throw new UploadError('O ZIP está corrompido.');
  }
  if (failure) throw failure;
  return out;
}

/**
 * Devolve os KML (texto) de um envio. `gzip` é o que o navegador aplica antes de enviar;
 * ZIP/KMZ vêm como estão. Qualquer arquivo que não seja KML nem ZIP é recusado.
 */
export function unpackUpload(filename: string, body: Uint8Array, opts: { gzip?: boolean } = {}): { kmls: UnpackedKml[]; raw: Uint8Array; csv?: string } {
  let raw = body;
  if (opts.gzip || isGzip(body)) {
    try {
      raw = gunzipSync(body, { maxOutputLength: MAX_UNPACKED_BYTES });
    } catch {
      throw new UploadError('O arquivo comprimido está corrompido ou é grande demais.');
    }
  }
  if (!raw.length) throw new UploadError('O arquivo está vazio.');

  let kmls: UnpackedKml[];
  if (isZip(raw)) {
    kmls = unzipKmls(raw);
    if (!kmls.length) throw new UploadError('O ZIP não tem nenhum arquivo .kml.');
  } else {
    const xml = Buffer.from(raw).toString('utf8').replace(/^﻿/, '');
    if (!/<kml[\s>]/i.test(xml.slice(0, 4096))) {
      // não é KML: pode ser o cadastro de produtores em CSV (exportação do SAP)
      const text = decodeText(raw);
      if (looksLikeProducerCsv(text)) return { kmls: [], raw, csv: text };
      throw new UploadError('Isto não parece um arquivo de rotas ou de produtores. Envie o .kml de rotas, um .zip com KML de produtores ou o .csv do cadastro de produtores.');
    }
    kmls = [{ name: filename, xml }];
  }
  for (const k of kmls) {
    try {
      assertSafeXml(k.xml);
    } catch (e) {
      if (e instanceof UnsafeXmlError) throw new UploadError(`${k.name}: ${e.message}.`);
      throw e;
    }
  }
  return { kmls, raw };
}
