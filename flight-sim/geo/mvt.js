// Minimal Mapbox Vector Tile 2.x decoder. Unknown protobuf fields are skipped.
// Geometry coordinates are normalized to the tile's [0,1] extent.
const decoder = new TextDecoder();

class Reader {
  constructor(bytes) {
    this.bytes = bytes;
    this.pos = 0;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  varint() {
    let result = 0,
      shift = 0,
      byte;
    do {
      if (this.pos >= this.bytes.length || shift > 63) throw new Error('Invalid protobuf varint');
      byte = this.bytes[this.pos++];
      result += (byte & 127) * 2 ** shift;
      shift += 7;
    } while (byte & 128);
    return result;
  }
  bytesField() {
    const length = this.varint(),
      end = this.pos + length;
    if (end > this.bytes.length) throw new Error('Truncated protobuf');
    const result = this.bytes.subarray(this.pos, end);
    this.pos = end;
    return result;
  }
  string() {
    return decoder.decode(this.bytesField());
  }
  fixed32() {
    const result = this.view.getFloat32(this.pos, true);
    this.pos += 4;
    return result;
  }
  fixed64() {
    const result = this.view.getFloat64(this.pos, true);
    this.pos += 8;
    return result;
  }
  skip(wire) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) this.bytesField();
    else if (wire === 5) this.pos += 4;
    else throw new Error('Invalid protobuf wire type');
  }
  parse(fn) {
    while (this.pos < this.bytes.length) {
      const tag = this.varint(),
        field = Math.floor(tag / 8),
        wire = tag & 7;
      if (!fn(field, wire)) this.skip(wire);
    }
  }
}
const signed = (value) => (value % 2 ? -(value + 1) / 2 : value / 2);

function readValue(bytes) {
  let value = null;
  const reader = new Reader(bytes);
  reader.parse((field) => {
    if (field === 1) value = reader.string();
    else if (field === 2) value = reader.fixed32();
    else if (field === 3) value = reader.fixed64();
    else if (field === 4 || field === 5) value = reader.varint();
    else if (field === 6) value = signed(reader.varint());
    else if (field === 7) value = Boolean(reader.varint());
    else return false;
    return true;
  });
  return value;
}

function packed(bytes) {
  const reader = new Reader(bytes),
    list = [];
  while (reader.pos < bytes.length) list.push(reader.varint());
  return list;
}

function readFeature(bytes, keys, values, extent) {
  const reader = new Reader(bytes);
  let id = 0,
    tags = [],
    type = 0,
    geometry;
  reader.parse((field) => {
    if (field === 1) id = reader.varint();
    else if (field === 2) tags = packed(reader.bytesField());
    else if (field === 3) type = reader.varint();
    else if (field === 4) geometry = reader.bytesField();
    else return false;
    return true;
  });
  if (!geometry || type < 1 || type > 3) return null;
  const properties = Object.create(null);
  for (let i = 0; i + 1 < tags.length; i += 2) properties[keys[tags[i]]] = values[tags[i + 1]];
  const paths = [];
  const commands = new Reader(geometry);
  let x = 0,
    y = 0,
    path;
  while (commands.pos < geometry.length) {
    const command = commands.varint();
    const op = command & 7,
      count = Math.floor(command / 8);
    if (op === 1 || op === 2) {
      for (let i = 0; i < count; i++) {
        x += signed(commands.varint());
        y += signed(commands.varint());
        if (op === 1 || !path) paths.push((path = []));
        path.push([x / extent, y / extent]);
      }
    } else if (op !== 7) throw new Error('Unknown vector tile geometry command');
  }
  return { id, properties, type, paths };
}

const LAYERS = new Set([
  'water',
  'waterway',
  'landcover',
  'landuse',
  'park',
  'transportation',
  'building',
  'aeroway',
]);

function readLayer(bytes) {
  let name,
    extent = 4096;
  const keys = [],
    values = [],
    features = [];
  const reader = new Reader(bytes);
  reader.parse((field) => {
    if (field === 1) name = reader.string();
    else if (field === 2) features.push(reader.bytesField());
    else if (field === 3) keys.push(reader.string());
    else if (field === 4) values.push(readValue(reader.bytesField()));
    else if (field === 5) extent = reader.varint();
    else return false;
    return true;
  });
  if (!LAYERS.has(name)) return null;
  return [name, features.map((feature) => readFeature(feature, keys, values, extent)).filter(Boolean)];
}

export function decodeTile(buffer) {
  const layers = Object.create(null);
  const reader = new Reader(new Uint8Array(buffer));
  reader.parse((field) => {
    if (field !== 3) return false;
    const layer = readLayer(reader.bytesField());
    if (layer) layers[layer[0]] = layer[1];
    return true;
  });
  return layers;
}
