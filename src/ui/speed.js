// The one place a ride's speed source is chosen: the bike's sensor when one is
// connected, otherwise the on-screen test pedals.
import { createSimulatedSpeedSource } from '../core/speed/simulated.js';

/**
 * @param {ReturnType<import('./bikeSensor.js').createBikeSensor>} [sensor]
 * @returns {{source: import('../contracts.js').SpeedSource & Record<string, any>, isSimulated: boolean}}
 */
export function createSpeedSource(sensor) {
  if (sensor && sensor.isConnected()) return { source: sensor.speedSource, isSimulated: false };
  // Starts with a target of 0: nothing moves until she "pedals".
  return { source: createSimulatedSpeedSource({ initialSpeedMps: 0 }), isSimulated: true };
}
