import { PathContext, drawPng } from '../picture/canvas';
import { fontString } from './genome';
import { Scene } from './scene';

const ALIGN = { start: 'left', middle: 'center', end: 'right' } as const;

/** Paints `scene` on `context`, as its SVG draws it (FR-FING-06). */
export function paint(context: PathContext, scene: Scene): void {
  context.fillStyle = scene.background;
  context.fillRect(0, 0, scene.width, scene.height);
  context.lineCap = 'round';
  context.lineJoin = 'round';
  for (const shape of scene.shapes) {
    switch (shape.kind) {
      case 'rect':
        context.fillStyle = shape.fill;
        context.fillRect(shape.x, shape.y, shape.width, shape.height);
        break;
      case 'lines':
        context.strokeStyle = shape.stroke;
        context.lineWidth = shape.width;
        context.setLineDash(shape.dash ? [...shape.dash] : []);
        context.beginPath();
        for (const line of shape.lines) {
          line.forEach(([x, y], index) =>
            index === 0 ? context.moveTo(x, y) : context.lineTo(x, y),
          );
        }
        context.stroke();
        break;
      case 'circle':
        context.setLineDash([]);
        context.beginPath();
        context.arc(shape.x, shape.y, shape.r, 0, 2 * Math.PI);
        context.closePath();
        context.fillStyle = shape.fill;
        context.fill();
        if (shape.stroke !== undefined) {
          context.strokeStyle = shape.stroke;
          context.lineWidth = shape.strokeWidth ?? 1;
          context.stroke();
        }
        break;
      case 'text':
        context.fillStyle = shape.fill;
        context.font = fontString(shape.font);
        context.textAlign = ALIGN[shape.align];
        context.textBaseline = 'alphabetic';
        context.fillText(shape.text, shape.x, shape.y);
        break;
    }
  }
}

/**
 * `scene` as a PNG, drawn on `canvas` in the browser, once BuhTig's display face has loaded, and
 * sent to no one (FR-FING-06). It fails where the browser cannot draw a canvas so large.
 */
export function draw(canvas: HTMLCanvasElement, scene: Scene): Promise<Blob> {
  return drawPng(canvas, scene.width, scene.height, (context) => paint(context, scene));
}
