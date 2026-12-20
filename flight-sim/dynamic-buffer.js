// Particles are packed from the start of each attribute. A hidden mesh may
// still have an unconsumed range from a previous frame, so replace it.
export function uploadActive(attribute, count) {
  if (!count) return;
  attribute.clearUpdateRanges();
  if (count < attribute.count) attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}
