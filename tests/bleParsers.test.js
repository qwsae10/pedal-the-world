import { test, assert, assertEqual, assertClose } from './harness.js';
import {
  BLE, bytesFromHex, parseCscMeasurement, parseIndoorBikeData, createSpeedEstimator, parsePowerMeasurement,
} from '../src/core/speed/bleParsers.js';

// Little-endian packet builders so tests read as field values, not bytes.
const le = (v, n) => { const out = []; for (let i = 0; i < n; i++) out.push(Math.floor(v / 2 ** (8 * i)) & 0xff); return out; };
const csc = ({ wheel, crank }) => [
  (wheel ? 1 : 0) | (crank ? 2 : 0),
  ...(wheel ? [...le(wheel[0], 4), ...le(wheel[1], 2)] : []),
  ...(crank ? [...le(crank[0], 2), ...le(crank[1], 2)] : []),
];
const kmh = (v) => v / 3.6;

test('ble: UUID constants', () => {
  assertEqual([BLE.CSC_SERVICE, BLE.CSC_MEASUREMENT, BLE.FTMS_SERVICE, BLE.INDOOR_BIKE_DATA],
    [0x1816, 0x2a5b, 0x1826, 0x2ad2]);
});

test('ble: bytesFromHex accepts separators and either case', () => {
  assertEqual(Array.from(bytesFromHex('03 0A-00:fF')), [3, 10, 0, 255]);
  assertEqual(Array.from(bytesFromHex('030a00')), [3, 10, 0]);
  assertEqual(Array.from(bytesFromHex('  01\n02 ')), [1, 2]);
});

test('ble: bytesFromHex rejects bad input', () => {
  assertEqual(bytesFromHex('030'), null);
  assertEqual(bytesFromHex('0g'), null);
  assertEqual(bytesFromHex(''), null);
  assertEqual(bytesFromHex(null), null);
  assertEqual(bytesFromHex(42), null);
});

test('ble: CSC wheel only', () => {
  const m = parseCscMeasurement(csc({ wheel: [0x01020304, 2048] }));
  assertEqual(m, { wheelRevs: 0x01020304, wheelTime: 2, crankRevs: null, crankTime: null });
});

test('ble: CSC crank only', () => {
  const m = parseCscMeasurement(csc({ crank: [513, 512] }));
  assertEqual(m, { wheelRevs: null, wheelTime: null, crankRevs: 513, crankTime: 0.5 });
});

test('ble: CSC wheel and crank, top-bit uint32 stays positive', () => {
  const m = parseCscMeasurement(csc({ wheel: [0xfffffffe, 65535], crank: [7, 1024] }));
  assertEqual(m, { wheelRevs: 0xfffffffe, wheelTime: 65535 / 1024, crankRevs: 7, crankTime: 1 });
});

test('ble: CSC with no data, short packets and other input types', () => {
  assertEqual(parseCscMeasurement([0]), { wheelRevs: null, wheelTime: null, crankRevs: null, crankTime: null });
  assertEqual(parseCscMeasurement([1, 0, 0, 0, 0, 0]), null); // wheel needs 6 bytes
  assertEqual(parseCscMeasurement([3, 0, 0, 0, 0, 0, 0, 0, 0, 0]), null);
  assertEqual(parseCscMeasurement([]), null);
  const u8 = new Uint8Array([0, 0xff, 2, 1, 4, 0, 0]);
  assertEqual(parseCscMeasurement(new DataView(u8.buffer, 2, 5)).crankRevs, 1 + 4 * 256);
  assertEqual(parseCscMeasurement('02 05 00 00 04').crankTime, 1);
});

test('ble: Indoor Bike speed only, and More Data hides speed', () => {
  const d = parseIndoorBikeData([0x00, 0x00, ...le(2500, 2)]);
  assertClose(d.speedMps, kmh(25), 1e-9);
  assertEqual([d.cadenceRpm, d.distanceM, d.powerW], [null, null, null]);
  const more = parseIndoorBikeData([0x05, 0x00, ...le(170, 2)]); // More Data + cadence
  assertEqual(more, { speedMps: null, cadenceRpm: 85, distanceM: null, powerW: null });
});

test('ble: Indoor Bike skips average speed, average cadence and resistance before power', () => {
  // speed, avg speed, cadence, avg cadence, distance, resistance (sint16), power, avg power, heart rate
  const flags = (1 << 1) | (1 << 2) | (1 << 3) | (1 << 4) | (1 << 5) | (1 << 6) | (1 << 7) | (1 << 9);
  const pkt = [...le(flags, 2), ...le(3000, 2), ...le(9999, 2), ...le(181, 2), ...le(7777, 2),
    ...le(70000, 3), ...le(12, 2), ...le(250, 2), ...le(111, 2), 140];
  const d = parseIndoorBikeData(pkt);
  assertClose(d.speedMps, kmh(30), 1e-9);
  assertEqual([d.cadenceRpm, d.distanceM, d.powerW], [90.5, 70000, 250]);
});

test('ble: Indoor Bike reads power after expended energy is skipped and negative power', () => {
  // Expended energy (bit 8) sits after power, so power must not be shifted by it.
  const flags = (1 << 2) | (1 << 6) | (1 << 8) | (1 << 11);
  const pkt = [...le(flags, 2), ...le(1000, 2), ...le(120, 2), ...le(-5 & 0xffff, 2),
    ...le(100, 2), ...le(400, 2), 7, ...le(600, 2)];
  const d = parseIndoorBikeData(pkt);
  assertEqual([d.cadenceRpm, d.powerW, d.distanceM], [60, -5, null]);
});

test('ble: Indoor Bike with a 1-byte resistance level (current GSS layout)', () => {
  const flags = (1 << 2) | (1 << 5) | (1 << 6);
  const pkt = [...le(flags, 2), ...le(2000, 2), ...le(160, 2), 9, ...le(180, 2)];
  const d = parseIndoorBikeData(pkt);
  assertEqual([d.cadenceRpm, d.powerW], [80, 180]);
});

test('ble: Indoor Bike malformed packets are null', () => {
  assertEqual(parseIndoorBikeData([0x00]), null);
  assertEqual(parseIndoorBikeData([0x00, 0x00, 0x10]), null);           // speed cut short
  assertEqual(parseIndoorBikeData([0x10, 0x00, 0, 0, 1, 2]), null);     // distance cut short
  assertEqual(parseIndoorBikeData('zz'), null);
});

test('ble: estimator wheel speed from two measurements', () => {
  const e = createSpeedEstimator();
  assertEqual(e.read(0), { speedMps: 0, cadenceRpm: null, source: null });
  e.onCsc(csc({ wheel: [100, 0] }), 0);
  e.onCsc(csc({ wheel: [104, 1024] }), 1000); // 4 revs in 1 s
  const r = e.read(1100);
  assertClose(r.speedMps, 4 * 2.1, 1e-9);
  assertEqual([r.cadenceRpm, r.source], [null, 'wheel']);
});

test('ble: estimator crank-only speed uses metres per crank rev', () => {
  const e = createSpeedEstimator({ metresPerCrankRev: 6 });
  e.onCsc(csc({ crank: [10, 0] }), 0);
  e.onCsc(csc({ crank: [11, 768] }), 800); // 1 rev in 0.75 s = 80 rpm
  const r = e.read(900);
  assertClose(r.cadenceRpm, 80, 1e-9);
  assertClose(r.speedMps, (80 / 60) * 6, 1e-9);
  assertEqual(r.source, 'crank');
});

test('ble: estimator prefers wheel over crank and still reports cadence', () => {
  const e = createSpeedEstimator({ wheelCircumferenceM: 2 });
  e.onCsc(csc({ wheel: [0, 0], crank: [0, 0] }), 0);
  e.onCsc(csc({ wheel: [3, 1024], crank: [1, 1024] }), 1000);
  const r = e.read(1000);
  assertEqual([r.speedMps, r.cadenceRpm, r.source], [6, 60, 'wheel']);
});

test('ble: estimator handles event time rollover', () => {
  const e = createSpeedEstimator();
  e.onCsc(csc({ wheel: [50, 65000], crank: [9, 65280] }), 0);
  e.onCsc(csc({ wheel: [52, 488], crank: [10, 768] }), 1000); // 1024 ticks after wrap
  const r = e.read(1000);
  assertClose(r.speedMps, 2 * 2.1, 1e-9);
  assertClose(r.cadenceRpm, 60, 1e-9);
});

test('ble: estimator handles crank and wheel counter rollover', () => {
  const e = createSpeedEstimator();
  e.onCsc(csc({ wheel: [0xffffffff, 0], crank: [65535, 0] }), 0);
  e.onCsc(csc({ wheel: [2, 1024], crank: [1, 1024] }), 1000);
  const r = e.read(1000);
  assertClose(r.speedMps, 3 * 2.1, 1e-9);
  assertClose(r.cadenceRpm, 120, 1e-9);
});

test('ble: stopped rider: repeated packets, then silence', () => {
  const e = createSpeedEstimator();
  e.onCsc(csc({ crank: [0, 0] }), 0);
  e.onCsc(csc({ crank: [1, 1024] }), 1000);
  for (let t = 2000; t <= 5000; t += 1000) e.onCsc(csc({ crank: [1, 1024] }), t);
  // Repeats do not count as revolutions: still moving at 3000, stopped after 1000 + 2500.
  assertClose(e.read(3000).speedMps, 5.5, 1e-9);
  const stopped = e.read(4000);
  assertEqual([stopped.speedMps, stopped.cadenceRpm, stopped.source], [0, 0, 'crank']);
  // Then the sensor goes quiet altogether.
  assertEqual(e.read(9000), { speedMps: 0, cadenceRpm: null, source: null });
});

test('ble: sensor that stops sending reads as stopped, and restart needs a fresh baseline', () => {
  const e = createSpeedEstimator();
  e.onCsc(csc({ wheel: [0, 0] }), 0);
  e.onCsc(csc({ wheel: [2, 1024] }), 1000);
  assertEqual(e.read(3500).speedMps, 2 * 2.1);
  assertEqual(e.read(3501), { speedMps: 0, cadenceRpm: null, source: null });
  // 70 s later the 64 s timer has wrapped unseen: first revolution only rebases.
  e.onCsc(csc({ wheel: [3, 6000] }), 71000);
  assertEqual(e.read(71000).speedMps, 0);
  e.onCsc(csc({ wheel: [5, 7024] }), 72000);
  assertClose(e.read(72000).speedMps, 2 * 2.1, 1e-9);
});

test('ble: reconnect with reset counters is dropped, then speed resumes', () => {
  const e = createSpeedEstimator();
  e.onCsc(csc({ wheel: [100000, 0], crank: [500, 0] }), 0);
  e.onCsc(csc({ wheel: [100002, 1024], crank: [501, 1024] }), 1000);
  e.onCsc(csc({ wheel: [1, 300], crank: [0, 300] }), 2000); // reset counters
  let r = e.read(2000);
  assertClose(r.speedMps, 2 * 2.1, 1e-9); // last good value kept, no absurd spike
  assertClose(r.cadenceRpm, 60, 1e-9);
  e.onCsc(csc({ wheel: [4, 1324], crank: [2, 1324] }), 3000);
  r = e.read(3000);
  assertClose(r.speedMps, 3 * 2.1, 1e-9);
  assertClose(r.cadenceRpm, 120, 1e-9);
});

test('ble: absurd wheel speed over 30 m/s is dropped', () => {
  const e = createSpeedEstimator();
  e.onCsc(csc({ wheel: [0, 0] }), 0);
  e.onCsc(csc({ wheel: [20, 1024] }), 1000); // 42 m/s
  assertEqual(e.read(1000), { speedMps: 0, cadenceRpm: null, source: 'wheel' });
});

test('ble: FTMS speed is preferred, and falls to 0 after silence', () => {
  const e = createSpeedEstimator();
  e.onCsc(csc({ wheel: [0, 0] }), 0);
  e.onCsc(csc({ wheel: [2, 1024] }), 1000);
  e.onIndoorBike([0x04, 0x00, ...le(1800, 2), ...le(140, 2)], 1000); // 18 km/h, 70 rpm
  const r = e.read(1500);
  assertClose(r.speedMps, kmh(18), 1e-9);
  assertEqual([r.cadenceRpm, r.source], [70, 'ftms']);
  // CSC goes quiet too, so after staleMs there is nothing.
  assertEqual(e.read(4000), { speedMps: 0, cadenceRpm: null, source: null });
});

test('ble: FTMS cadence-only bike: speed from cadence, split More Data packets', () => {
  const e = createSpeedEstimator();
  // Speed field present but always 0, cadence 90 rpm.
  e.onIndoorBike(new Uint8Array([0x04, 0x00, 0, 0, ...le(180, 2)]), 0);
  let r = e.read(100);
  assertClose(r.speedMps, 1.5 * 5.5, 1e-9);
  assertEqual([r.cadenceRpm, r.source], [90, 'crank']);
  e.reset();
  assertEqual(e.read(100), { speedMps: 0, cadenceRpm: null, source: null });
  // More Data packets carry only cadence; speed arrives separately.
  e.onIndoorBike('0500 b400', 0);
  e.onIndoorBike('0000 6009', 200); // 24 km/h
  r = e.read(300);
  assertClose(r.speedMps, kmh(24), 1e-9);
  assertEqual([r.cadenceRpm, r.source], [90, 'ftms']);
});

// ---- Cycling Power Measurement (the MYX / BODi bike's sensor) ----
const power = ({ watts = 0, wheel, crank, balance, torque }) => {
  let flags = 0;
  const body = [];
  if (balance !== undefined) { flags |= 0x01; body.push(balance); }
  if (torque !== undefined) { flags |= 0x04; body.push(...le(torque, 2)); }
  if (wheel) { flags |= 0x10; body.push(...le(wheel[0], 4), ...le(wheel[1], 2)); }
  if (crank) { flags |= 0x20; body.push(...le(crank[0], 2), ...le(crank[1], 2)); }
  return [...le(flags, 2), ...le(watts & 0xffff, 2), ...body];
};

test('ble: power measurement: power alone, and with wheel and crank data', () => {
  assertEqual(parsePowerMeasurement(power({ watts: 120 })), { powerW: 120, wheelRevs: null, wheelTicks: null, crankRevs: null, crankTicks: null });
  assertEqual(parsePowerMeasurement(power({ watts: -5, wheel: [70000, 2048], crank: [12, 1024] })),
    { powerW: -5, wheelRevs: 70000, wheelTicks: 2048, crankRevs: 12, crankTicks: 1024 });
  assertEqual(parsePowerMeasurement(power({ watts: 90, crank: [3, 500] })).crankRevs, 3);
});

test('ble: power measurement: fields before the revolution data are skipped', () => {
  const r = parsePowerMeasurement(power({ watts: 200, balance: 50, torque: 777, wheel: [9, 100], crank: [4, 200] }));
  assertEqual([r.wheelRevs, r.wheelTicks, r.crankRevs, r.crankTicks], [9, 100, 4, 200]);
});

test('ble: power measurement: a packet shorter than its flags promise is refused', () => {
  const full = power({ watts: 100, wheel: [1, 2], crank: [3, 4] });
  assertEqual(parsePowerMeasurement(full.slice(0, full.length - 1)), null);
  assertEqual(parsePowerMeasurement([0x00, 0x00, 0x10]), null);
  assert(parsePowerMeasurement(power({ watts: 1 }).concat([9, 9])) !== null, 'extra bytes are ignored');
});

test('ble: power sensor: cadence from its crank counts gives speed', () => {
  const e = createSpeedEstimator({ metresPerCrankRev: 5.5 });
  e.onPower(power({ watts: 80, crank: [10, 0] }), 0);
  e.onPower(power({ watts: 80, crank: [11, 1024] }), 1000);   // one turn a second = 60 rpm
  const r = e.read(1100);
  assertClose(r.cadenceRpm, 60, 1e-9);
  assertClose(r.speedMps, 5.5, 1e-9);
  assertEqual(r.source, 'crank');
});

test('ble: power sensor: its wheel clock runs at 2048 ticks a second', () => {
  const e = createSpeedEstimator({ wheelCircumferenceM: 2 });
  e.onPower(power({ wheel: [100, 0] }), 0);
  e.onPower(power({ wheel: [103, 2048] }), 1000);   // three turns in one second
  const r = e.read(1100);
  assertClose(r.speedMps, 6, 1e-9);
  assertEqual(r.source, 'wheel');
});

test('ble: power sensor: speed falls to zero when the pedals stop', () => {
  const e = createSpeedEstimator();
  e.onPower(power({ crank: [10, 0] }), 0);
  e.onPower(power({ crank: [11, 1024] }), 1000);
  assert(e.read(1200).speedMps > 0);
  for (let t = 2000; t <= 6000; t += 1000) e.onPower(power({ watts: 0, crank: [11, 1024] }), t);   // same counts repeated
  assertEqual(e.read(6100).speedMps, 0);
});

test('ble: the MYX bike sensor scrambles its packets; they are unscrambled', () => {
  // Captured from the bike with the pedals still.
  assertEqual(parsePowerMeasurement('8aa2aaaaf2a99a15af9d'),
    { powerW: 0, wheelRevs: null, wheelTicks: null, crankRevs: 856, crankTicks: 48944 });
  // Any standard packet, scrambled the same way, reads the same as the plain one.
  const plain = power({ watts: 135, wheel: [5000, 300], crank: [860, 52000] });
  assertEqual(parsePowerMeasurement(plain.map((v) => v ^ 0xaa)), parsePowerMeasurement(plain));
  // Reserved flag bits set either way round: not a packet we understand.
  assertEqual(parsePowerMeasurement([0x00, 0xe0, 0, 0]), null);
});

test('ble: the MYX bike sensor: pedalling gives cadence and speed', () => {
  const e = createSpeedEstimator({ metresPerCrankRev: 5.5 });
  const scr = (o) => power(o).map((v) => v ^ 0xaa);
  e.onPower(scr({ watts: 0, crank: [856, 48944] }), 0);
  e.onPower(scr({ watts: 60, crank: [857, 48944 + 819] }), 800);    // 75 rpm
  e.onPower(scr({ watts: 62, crank: [858, 48944 + 1638] }), 1600);
  const r = e.read(1700);
  assertClose(r.cadenceRpm, 75, 0.1);
  assertClose(r.speedMps, (75 / 60) * 5.5, 0.01);
});
