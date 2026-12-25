import type { Shot } from './types';

export interface Story {
  title: string;
  audience: string;
  scene: string;
  need: string;
  angle: string;
  scope: string;
  proof: string;
  materials: string;
  observe: string;
  result: string;
  opening: string;
  frames: Shot[];
}

// Array order is editorial. The second argument is the order on location.
export function shot(tile: number, order: number, seconds: number, name: string, camera: string,
  action: string, line: string, evidence: string, done: string): Shot {
  return { id: 's' + order, tile, capture_order: order, film_seconds: seconds, name, camera, action, line, evidence, done };
}
