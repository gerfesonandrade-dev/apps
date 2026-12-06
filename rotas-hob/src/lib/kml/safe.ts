// Defesas de entrada para KML/ZIP enviados pelo painel. O KML do SmartQuestion nunca
// precisa de DOCTYPE nem de entidades; qualquer um dos dois é tratado como ataque (XXE,
// "billion laughs") e o arquivo é rejeitado.
export class UnsafeXmlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeXmlError';
  }
}

export const MAX_KML_BYTES = 20 * 1024 * 1024;

export function assertSafeXml(xml: string): void {
  if (xml.length > MAX_KML_BYTES) throw new UnsafeXmlError('KML grande demais');
  if (/<!DOCTYPE/i.test(xml) || /<!ENTITY/i.test(xml)) {
    throw new UnsafeXmlError('KML com DOCTYPE ou ENTITY foi rejeitado');
  }
}

/** Nome de arquivo de ZIP seguro: sem caminho absoluto, sem "..", sem byte nulo. */
export function isSafeEntryName(name: string): boolean {
  if (name.includes('\0') || name.startsWith('/') || /^[a-zA-Z]:/.test(name)) return false;
  return !name.split(/[\\/]/).includes('..');
}
