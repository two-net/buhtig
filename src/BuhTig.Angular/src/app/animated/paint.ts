// Draws a card's scene on a canvas as it looks at a moment of its entrance (FR-SHARE-21): the
// server's paths, as they are, with what moves hidden, shown, faded, lowered or drawn in part.
import { Look, Looks } from './timeline';
import { GroupNode, Paint, PathNode, Scene, SceneNode } from './scene';

/** What of a canvas's 2D context drawing a scene needs, so that tests can stand in for it. */
export type Context = Pick<
  CanvasRenderingContext2D,
  | 'canvas'
  | 'save'
  | 'restore'
  | 'transform'
  | 'translate'
  | 'setTransform'
  | 'getTransform'
  | 'clearRect'
  | 'drawImage'
  | 'fillStyle'
  | 'strokeStyle'
  | 'globalAlpha'
  | 'lineWidth'
  | 'lineCap'
  | 'lineJoin'
  | 'miterLimit'
  | 'lineDashOffset'
  | 'setLineDash'
  | 'createLinearGradient'
> & {
  fill(path: Path2D): void;
  stroke(path: Path2D): void;
};

/** What a group passes down to what it holds: how opaque it is, and how it looks, if it moves. */
interface State {
  alpha: number;
  visible?: boolean;
  dash?: Look['dash'];
}

/**
 * Draws `scene` on `context`, of its size, each time as `looks` say. A group that fades is drawn
 * on `layer` first, a canvas of the same size, and then on the card as one, as SVG fades a group,
 * so that where its strokes cross they are no darker than elsewhere; without a layer, each of its
 * paths fades on its own.
 */
export class Painter {
  private readonly paths = new Map<string, Path2D>();

  constructor(
    private readonly scene: Scene,
    private readonly context: Context,
    private readonly layer?: Context,
    private readonly makePath: (d: string) => Path2D = (d) => new Path2D(d),
  ) {}

  paint(looks: Looks): void {
    const context = this.context;
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.globalAlpha = 1;
    this.children(context, this.scene.root, looks, { alpha: 1 }, true);
    context.restore();
  }

  private children(
    context: Context,
    group: GroupNode,
    looks: Looks,
    state: State,
    layered: boolean,
  ): void {
    for (const child of group.children) {
      this.node(context, child, looks, state, layered);
    }
  }

  private node(
    context: Context,
    node: SceneNode,
    looks: Looks,
    state: State,
    layered: boolean,
  ): void {
    if (node.kind === 'path') {
      this.path(context, node, state);
      return;
    }
    const look: Look = (node.id === undefined ? undefined : looks.get(node.id)) ?? {};
    const opacity = node.opacity * (look.opacity ?? 1);
    if (opacity <= 0) {
      return;
    }
    const inner: State = {
      alpha: state.alpha,
      visible: look.visible ?? state.visible,
      dash: look.dash ?? state.dash,
    };
    context.save();
    if (look.drop) {
      context.translate(0, look.drop);
    }
    if (node.matrix !== undefined) {
      context.transform(...node.matrix);
    }
    const layer = this.layer;
    if (opacity < 1 && layered && layer !== undefined) {
      // The group alone, whole, then on the card at its opacity.
      const { width, height } = this.scene;
      layer.save();
      layer.setTransform(1, 0, 0, 1, 0, 0);
      layer.clearRect(0, 0, width, height);
      layer.setTransform(context.getTransform());
      layer.globalAlpha = 1;
      this.children(layer, node, looks, { ...inner, alpha: 1 }, false);
      layer.restore();
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.globalAlpha = state.alpha * opacity;
      context.drawImage(layer.canvas, 0, 0);
    } else {
      this.children(context, node, looks, { ...inner, alpha: state.alpha * opacity }, layered);
    }
    context.restore();
  }

  private path(context: Context, node: PathNode, state: State): void {
    if (!(state.visible ?? !node.hidden)) {
      return;
    }
    const path = this.pathOf(node.d);
    if (node.fill !== undefined) {
      context.globalAlpha = state.alpha * node.fillOpacity;
      context.fillStyle = this.paintOf(context, node.fill);
      context.fill(path);
    }
    if (node.stroke !== undefined) {
      context.globalAlpha = state.alpha * node.strokeOpacity;
      context.strokeStyle = this.paintOf(context, node.stroke);
      context.lineWidth = node.strokeWidth;
      context.lineCap = node.lineCap;
      context.lineJoin = node.lineJoin;
      context.miterLimit = node.miterLimit;
      if (state.dash !== undefined) {
        context.setLineDash([state.dash.length]);
        context.lineDashOffset = state.dash.offset;
      }
      context.stroke(path);
      if (state.dash !== undefined) {
        context.setLineDash([]);
        context.lineDashOffset = 0;
      }
    }
  }

  /** The path of `d`, made once. */
  private pathOf(d: string): Path2D {
    let path = this.paths.get(d);
    if (path === undefined) {
      path = this.makePath(d);
      this.paths.set(d, path);
    }
    return path;
  }

  private paintOf(context: Context, paint: Paint): string | CanvasGradient {
    if (typeof paint === 'string') {
      return paint;
    }
    const gradient = context.createLinearGradient(paint.x1, paint.y1, paint.x2, paint.y2);
    for (const stop of paint.stops) {
      gradient.addColorStop(stop.offset, stop.color);
    }
    return gradient;
  }
}
