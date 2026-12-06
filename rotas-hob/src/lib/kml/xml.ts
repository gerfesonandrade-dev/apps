import { XMLParser } from 'fast-xml-parser';

/** Parser único do KML. Sem DOCTYPE/entidades externas (veja assertSafeXml em safe.ts). */
export const kmlParser = new XMLParser({
  ignoreAttributes: true,
  parseTagValue: false, // nada de converter "0123" em número
  processEntities: true, // o <description> chega como HTML escapado
  isArray: (name) => name === 'Placemark' || name === 'Folder',
});
