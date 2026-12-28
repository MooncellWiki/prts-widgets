const f32 = Math.fround;

// InitialModule::Start (PC 2801, 0xB11801). One ULP can decide whether a
// particle releases its slot. Intel RCPPS estimates 1/x at the midpoint of
// an 11-bit mantissa bin and rounds the result to 12 fraction bits.
export function inverseLifetime(lifetime: number) {
  const x = f32(Math.max(1e-5, lifetime));
  if (x >= 2 ** 126) return 0; // RCPPS flushes subnormal results to zero.
  const scale = 2 ** Math.floor(Math.log2(x));
  const midpoint = (Math.floor((x / scale) * 2048) + 0.5) / 2048;
  const estimate = Math.round(8192 / midpoint) / 8192 / scale;
  // Only the first Newton step uses the biased constant at RVA 0x17616A0.
  const first = f32(estimate * f32(2.000000476837158 - f32(estimate * x)));
  return f32(first * f32(2 - f32(first * x)));
}
