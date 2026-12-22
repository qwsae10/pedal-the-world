// Turns raw Bluetooth LE bike sensor packets into speed. Supports the three
// standard services: Cycling Speed and Cadence (CSC), Fitness Machine (FTMS)
// and Cycling Power (the MYX / BODi bike's own sensor is one of these).
// Layouts follow the Bluetooth SIG GATT Specification Supplement (GSS).
// Pure logic: packet arrival times come in as arguments.

/** Standard 16-bit UUIDs for the services and characteristics read here. */
export const BLE = {
  CSC_SERVICE: 0x1816,
  CSC_MEASUREMENT: 0x2a5b,
  FTMS_SERVICE: 0x1826,
  INDOOR_BIKE_DATA: 0x2ad2,
  POWER_SERVICE: 0x1818,
  POWER_MEASUREMENT: 0x2a63,
};

/**
 * Anything a packet may arrive as: Web Bluetooth gives a DataView, the Android
 * wrapper gives a hex string, tests use plain arrays.
 * @typedef {Uint8Array|DataView|ArrayBuffer|number[]|string} PacketInput
 */

/**
 * @typedef {Object} CscMeasurement
 * @property {number|null} wheelRevs  cumulative wheel revolutions (uint32)
 * @property {number|null} wheelTime  last wheel event time, seconds (wraps every 64 s)
 * @property {number|null} crankRevs  cumulative crank revolutions (uint16)
 * @property {number|null} crankTime  last crank event time, seconds (wraps every 64 s)
 */

/**
 * @typedef {Object} IndoorBikeData
 * @property {number|null} speedMps    instantaneous speed
 * @property {number|null} cadenceRpm  instantaneous cadence
 * @property {number|null} distanceM   total distance this session
 * @property {number|null} powerW      instantaneous power
 */

/**
 * @typedef {Object} SpeedReading
 * @property {number} speedMps                 0 when stopped or no sensor
 * @property {number|null} cadenceRpm          null if no sensor has reported cadence
 * @property {'wheel'|'crank'|'ftms'|null} source
 *   How the speed was worked out; null when no packet arrived within staleMs.
 */

/**
 * @typedef {Object} SpeedEstimatorOptions
 * @property {number} [wheelCircumferenceM=2.1]
 * @property {number} [metresPerCrankRev=5.5]  for sensors that report only cadence
 * @property {number} [staleMs=2500]           no new revolution or packet for this long = stopped
 */

/**
 * @typedef {Object} SpeedEstimator
 * @property {(bytes: PacketInput, nowMs: number) => void} onCsc
 * @property {(bytes: PacketInput, nowMs: number) => void} onIndoorBike
 * @property {(nowMs: number) => SpeedReading} read
 * @property {() => void} reset
 */

const TICKS_PER_S = 1024;
const TIME_WRAP = 0x10000;
const CRANK_WRAP = 0x10000;
const WHEEL_WRAP = 0x100000000;
const MAX_SPEED_MPS = 30;

/**
 * "03 0A-00", "03:0a:00" or "030a00" to bytes. Null for anything that is not
 * a whole number of hex bytes (including an empty string).
 * @param {string} hex
 * @returns {Uint8Array|null}
 */
export function bytesFromHex(hex) {
  if (typeof hex !== 'string') return null;
  const clean = hex.replace(/[\s:-]/g, '');
  if (clean.length === 0 || clean.length % 2 !== 0 || /[^0-9a-fA-F]/.test(clean)) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
  return out;
}

/**
 * @param {PacketInput} input
 * @returns {Uint8Array|null}
 */
function toBytes(input) {
  if (input instanceof Uint8Array) return input;
  if (typeof input === 'string') return bytesFromHex(input);
  if (typeof DataView !== 'undefined' && input instanceof DataView) {
    return new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  }
  if (input instanceof ArrayBuffer) return new Uint8Array(input);
  if (Array.isArray(input)) {
    for (const b of input) if (!Number.isInteger(b) || b < 0 || b > 255) return null;
    return Uint8Array.from(input);
  }
  return null;
}

const u16 = (b, i) => b[i] | (b[i + 1] << 8);
const s16 = (b, i) => { const v = u16(b, i); return v >= 0x8000 ? v - 0x10000 : v; };
const u24 = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
// Multiply rather than shift: a shifted top byte would turn the uint32 negative.
const u32 = (b, i) => u16(b, i) + u16(b, i + 2) * 0x10000;

/** CSC fields with times left as raw 1/1024 s ticks, for wrap arithmetic. */
function parseCscRaw(input) {
  const b = toBytes(input);
  if (!b || b.length < 1) return null;
  const flags = b[0];
  const hasWheel = (flags & 0x01) !== 0;
  const hasCrank = (flags & 0x02) !== 0;
  if (b.length < 1 + (hasWheel ? 6 : 0) + (hasCrank ? 4 : 0)) return null;
  let i = 1;
  const out = { wheelRevs: null, wheelTicks: null, crankRevs: null, crankTicks: null };
  if (hasWheel) { out.wheelRevs = u32(b, i); out.wheelTicks = u16(b, i + 4); i += 6; }
  if (hasCrank) { out.crankRevs = u16(b, i); out.crankTicks = u16(b, i + 2); }
  return out;
}

/**
 * CSC Measurement (0x2A5B): flags (bit 0 wheel data, bit 1 crank data), then
 * uint32 wheel revs + uint16 wheel time, then uint16 crank revs + uint16 crank time.
 * @param {PacketInput} bytes
 * @returns {CscMeasurement|null} null if the packet is shorter than its flags promise
 */
export function parseCscMeasurement(bytes) {
  const r = parseCscRaw(bytes);
  if (!r) return null;
  return {
    wheelRevs: r.wheelRevs,
    wheelTime: r.wheelTicks === null ? null : r.wheelTicks / TICKS_PER_S,
    crankRevs: r.crankRevs,
    crankTime: r.crankTicks === null ? null : r.crankTicks / TICKS_PER_S,
  };
}

// Indoor Bike Data optional fields after the speed, in packet order:
// [flag bit, size in bytes, name to keep or null to skip].
// Resistance Level is uint8 in the current GSS but sint16 in FTMS 1.0 and on
// many real bikes, so its size is settled per packet from the packet length.
const IBD_FIELDS = [
  [1, 2, null],          // average speed
  [2, 2, 'cadence'],     // instantaneous cadence, 0.5 rpm
  [3, 2, null],          // average cadence
  [4, 3, 'distance'],    // total distance, m
  [5, 'R', null],        // resistance level, 1 or 2 bytes
  [6, 2, 'power'],       // instantaneous power, sint16 W
  [7, 2, null],          // average power
  [8, 5, null],          // expended energy: total uint16, per hour uint16, per minute uint8
  [9, 1, null],          // heart rate
  [10, 1, null],         // metabolic equivalent
  [11, 2, null],         // elapsed time
  [12, 2, null],         // remaining time
];

function ibdLength(flags, resistanceSize) {
  let n = 2 + ((flags & 1) === 0 ? 2 : 0);
  for (const [bit, size] of IBD_FIELDS) {
    if (flags & (1 << bit)) n += size === 'R' ? resistanceSize : size;
  }
  return n;
}

/**
 * Indoor Bike Data (0x2AD2): uint16 flags, then optional fields in fixed order.
 * Bit 0 is "More Data": instantaneous speed is present when it is 0.
 * @param {PacketInput} bytes
 * @returns {IndoorBikeData|null} null if the packet is shorter than its flags promise
 */
export function parseIndoorBikeData(bytes) {
  const b = toBytes(bytes);
  if (!b || b.length < 2) return null;
  const flags = u16(b, 0);
  const len1 = ibdLength(flags, 1);
  const len2 = ibdLength(flags, 2);
  // An exact fit with a 1-byte resistance wins; otherwise assume the common 2.
  let resistanceSize;
  if (b.length === len1 && len1 !== len2) resistanceSize = 1;
  else if (b.length >= len2) resistanceSize = 2;
  else return null;

  const out = { speedMps: null, cadenceRpm: null, distanceM: null, powerW: null };
  let i = 2;
  if ((flags & 1) === 0) { out.speedMps = u16(b, i) / 100 / 3.6; i += 2; }
  for (const [bit, size, name] of IBD_FIELDS) {
    if (!(flags & (1 << bit))) continue;
    if (name === 'cadence') out.cadenceRpm = u16(b, i) / 2;
    else if (name === 'distance') out.distanceM = u24(b, i);
    else if (name === 'power') out.powerW = s16(b, i);
    i += size === 'R' ? resistanceSize : size;
  }
  return out;
}

const positive = (v, fallback) => (typeof v === 'number' && isFinite(v) && v > 0 ? v : fallback);

/**
 * Turns a stream of CSC or FTMS packets into a current speed.
 * Preference: FTMS speed, then FTMS cadence, then CSC wheel, then CSC crank.
 * @param {SpeedEstimatorOptions} [opts]
 * @returns {SpeedEstimator}
 */
/**
 * Cycling Power Measurement (0x2A63): uint16 flags, sint16 instantaneous power
 * in watts, then optional fields in flag order. Read here: wheel revolution
 * data (bit 4: uint32 revolutions + uint16 event time in 1/2048 s) and crank
 * revolution data (bit 5: uint16 revolutions + uint16 event time in 1/1024 s).
 * Pedal balance (bit 0, 1 byte) and accumulated torque (bit 2, 2 bytes) come
 * before them and are skipped.
 *
 * The MYX / BODi bike's own sensor ("BKSNSR…") sends this packet with every
 * byte XORed with 0xAA, presumably so that only its maker's apps read it. That
 * always sets flag bits the standard reserves as zero, which is how it is
 * recognised here and undone. Seen on the bike on 29 November 2026:
 * 8aa2aaaaf2a99a15af9d is flags 0x0820, 0 W, crank count 856.
 * @param {PacketInput} bytes
 * @returns {{powerW: number, wheelRevs: number|null, wheelTicks: number|null, crankRevs: number|null, crankTicks: number|null}|null}
 *   times as raw ticks (wheel 1/2048 s, crank 1/1024 s); null if the packet is too short or makes no sense
 */
const POWER_RESERVED_FLAGS = 0xe000;   // bits 13 to 15: always zero in a real packet
const POWER_MASK = 0xaa;                // the MYX sensor's scrambling

export function parsePowerMeasurement(bytes) {
  let b = toBytes(bytes);
  if (!b || b.length < 4) return null;
  if ((u16(b, 0) & POWER_RESERVED_FLAGS) !== 0) {
    b = b.map((v) => v ^ POWER_MASK);
    if ((u16(b, 0) & POWER_RESERVED_FLAGS) !== 0) return null;
  }
  const flags = u16(b, 0);
  let i = 4;
  if (flags & 0x01) i += 1;
  if (flags & 0x04) i += 2;
  const hasWheel = (flags & 0x10) !== 0;
  const hasCrank = (flags & 0x20) !== 0;
  if (b.length < i + (hasWheel ? 6 : 0) + (hasCrank ? 4 : 0)) return null;
  const out = { powerW: s16(b, 2), wheelRevs: null, wheelTicks: null, crankRevs: null, crankTicks: null };
  if (hasWheel) { out.wheelRevs = u32(b, i); out.wheelTicks = u16(b, i + 4); i += 6; }
  if (hasCrank) { out.crankRevs = u16(b, i); out.crankTicks = u16(b, i + 2); }
  return out;
}

/** The power sensor counts wheel time twice as finely as the speed-and-cadence one. */
const POWER_WHEEL_TICKS_PER_S = 2048;

export function createSpeedEstimator(opts = {}) {
  const wheelCircumferenceM = positive(opts.wheelCircumferenceM, 2.1);
  const metresPerCrankRev = positive(opts.metresPerCrankRev, 5.5);
  const staleMs = positive(opts.staleMs, 2500);
  // Slow pedalling leaves seconds between turns: at 20 a minute, three. So a
  // channel is only quiet once a turn is well overdue at the pace she was going.
  const STALE_MOST_MS = Math.max(staleMs, 4500);
  const quietAfterMs = (ch) => (ch.revsPerS > 0
    ? Math.min(STALE_MOST_MS, Math.max(staleMs, 1600 / ch.revsPerS + 1000)) : staleMs);

  // One CSC channel (wheel or crank): the last counters and the last good rate.
  const makeChannel = (revWrap) => ({
    revWrap,
    revs: null,       // last counters seen
    ticks: null,
    packetMs: null,   // last packet carrying this channel
    eventMs: null,    // last packet with a new revolution in it
    revsPerS: null,   // last accepted rate
  });

  let wheel, crank, ftms;
  function reset() {
    wheel = makeChannel(WHEEL_WRAP);
    crank = makeChannel(CRANK_WRAP);
    ftms = { packetMs: null, speedMps: null, speedMs: null, cadenceRpm: null, cadenceMs: null };
  }
  reset();

  /**
   * @param {number} metresPerRev used only to reject absurd samples
   * @param {number} [ticksPerS]  the sensor's clock: 1024 a second unless told otherwise
   */
  function feedChannel(ch, revs, ticks, nowMs, metresPerRev, ticksPerS = TICKS_PER_S) {
    const hadBaseline = ch.revs !== null;
    const quietTooLong = ch.eventMs === null || nowMs - ch.eventMs > STALE_MOST_MS;
    const dRevs = hadBaseline ? (revs - ch.revs + ch.revWrap) % ch.revWrap : 0;
    const dTicks = hadBaseline ? (ticks - ch.ticks + TIME_WRAP) % TIME_WRAP : 0;
    ch.packetMs = nowMs;
    // Stopped sensors repeat the same counters; that is not a new event.
    if (hadBaseline && dRevs === 0) {
      ch.ticks = ticks;
      return;
    }
    ch.revs = revs;
    ch.ticks = ticks;
    ch.eventMs = nowMs;
    // After a long pause the 64 s event timer may have wrapped unseen, so the
    // first revolution only sets a new baseline, and the old rate is forgotten.
    if (!hadBaseline || quietTooLong) { ch.revsPerS = null; return; }
    if (dTicks === 0) return;
    const revsPerS = dRevs / (dTicks / ticksPerS);
    // A reconnect with reset counters shows up as a huge jump; drop it.
    if (revsPerS * metresPerRev > MAX_SPEED_MPS) return;
    ch.revsPerS = revsPerS;
  }

  const fresh = (ms, nowMs) => ms !== null && nowMs - ms <= staleMs;

  /** Rate of a CSC channel now: 0 once the next revolution is well overdue. */
  function channelRate(ch, nowMs) {
    if (ch.revsPerS === null || ch.eventMs === null || nowMs - ch.eventMs > quietAfterMs(ch)) return 0;
    return ch.revsPerS;
  }

  return {
    onCsc(bytes, nowMs) {
      const r = parseCscRaw(bytes);
      if (!r) return;
      if (r.wheelRevs !== null) feedChannel(wheel, r.wheelRevs, r.wheelTicks, nowMs, wheelCircumferenceM);
      if (r.crankRevs !== null) feedChannel(crank, r.crankRevs, r.crankTicks, nowMs, metresPerCrankRev);
    },

    /** A Cycling Power Measurement packet: its wheel and crank counts work like the CSC ones. */
    onPower(bytes, nowMs) {
      const r = parsePowerMeasurement(bytes);
      if (!r) return;
      if (r.wheelRevs !== null) feedChannel(wheel, r.wheelRevs, r.wheelTicks, nowMs, wheelCircumferenceM, POWER_WHEEL_TICKS_PER_S);
      if (r.crankRevs !== null) feedChannel(crank, r.crankRevs, r.crankTicks, nowMs, metresPerCrankRev);
    },

    onIndoorBike(bytes, nowMs) {
      const d = parseIndoorBikeData(bytes);
      if (!d) return;
      ftms.packetMs = nowMs;
      // Packets split with "More Data" carry speed and cadence separately, so
      // each keeps its own timestamp.
      if (d.speedMps !== null && d.speedMps <= MAX_SPEED_MPS) {
        ftms.speedMps = d.speedMps;
        ftms.speedMs = nowMs;
      }
      if (d.cadenceRpm !== null && (d.cadenceRpm / 60) * metresPerCrankRev <= MAX_SPEED_MPS) {
        ftms.cadenceRpm = d.cadenceRpm;
        ftms.cadenceMs = nowMs;
      }
    },

    read(nowMs) {
      const ftmsLive = fresh(ftms.packetMs, nowMs);
      const ftmsCadence = ftmsLive && fresh(ftms.cadenceMs, nowMs) ? ftms.cadenceRpm : null;
      const crankLive = fresh(crank.packetMs, nowMs);
      const crankRpm = crankLive && crank.revs !== null ? channelRate(crank, nowMs) * 60 : null;
      const cadenceRpm = ftmsCadence !== null ? ftmsCadence : crankRpm;

      if (ftmsLive && fresh(ftms.speedMs, nowMs)) {
        // Some bikes fill the speed field with 0 and only measure cadence.
        if (!(ftms.speedMps === 0 && ftmsCadence > 0)) {
          return { speedMps: ftms.speedMps, cadenceRpm, source: 'ftms' };
        }
      }
      if (ftmsCadence !== null) {
        return { speedMps: (ftmsCadence / 60) * metresPerCrankRev, cadenceRpm, source: 'crank' };
      }
      if (fresh(wheel.packetMs, nowMs)) {
        return { speedMps: channelRate(wheel, nowMs) * wheelCircumferenceM, cadenceRpm, source: 'wheel' };
      }
      if (crankRpm !== null) {
        return { speedMps: (crankRpm / 60) * metresPerCrankRev, cadenceRpm, source: 'crank' };
      }
      if (ftmsLive) return { speedMps: 0, cadenceRpm, source: 'ftms' };
      return { speedMps: 0, cadenceRpm: null, source: null };
    },

    reset,
  };
}
