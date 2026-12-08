import { Component, computed, input } from '@angular/core';
import { Scene, Shape, pathData } from './scene';

/** A shape as the template draws it, a path's lines already its `d`. */
type Drawn =
  Exclude<Shape, { kind: 'lines' }> | (Extract<Shape, { kind: 'lines' }> & { d: string });

/**
 * A scene drawn as SVG in the page, as its SVG download draws it (FR-FING-06): an image whose
 * text alternative is `label` (NFR-UX-04), or, without one, for the eye alone, as beside words
 * that say what it is. It draws with attributes alone, which the page's Content Security Policy
 * lets in (NFR-SEC-06), and its text is interpolated, so that a name from GitHub is escaped
 * (NFR-SEC-03).
 */
@Component({
  selector: 'app-scene',
  template: `
    @let shown = scene();
    <svg
      xmlns="http://www.w3.org/2000/svg"
      [attr.viewBox]="'0 0 ' + shown.width + ' ' + shown.height"
      [attr.width]="shown.width"
      [attr.height]="shown.height"
      [attr.role]="label() === undefined ? null : 'img'"
      [attr.aria-label]="label() ?? null"
      [attr.aria-hidden]="label() === undefined ? 'true' : null"
      focusable="false"
    >
      <rect
        [attr.width]="shown.width"
        [attr.height]="shown.height"
        [attr.fill]="shown.background"
      />
      @for (shape of shapes(); track $index) {
        @switch (shape.kind) {
          @case ('rect') {
            <rect
              [attr.x]="shape.x"
              [attr.y]="shape.y"
              [attr.width]="shape.width"
              [attr.height]="shape.height"
              [attr.fill]="shape.fill"
            />
          }
          @case ('lines') {
            <path
              [attr.d]="shape.d"
              fill="none"
              [attr.stroke]="shape.stroke"
              [attr.stroke-width]="shape.width"
              stroke-linecap="round"
              stroke-linejoin="round"
              [attr.stroke-dasharray]="shape.dash ? shape.dash.join(' ') : null"
            />
          }
          @case ('circle') {
            <circle
              [attr.cx]="shape.x"
              [attr.cy]="shape.y"
              [attr.r]="shape.r"
              [attr.fill]="shape.fill"
              [attr.stroke]="shape.stroke ?? null"
              [attr.stroke-width]="shape.strokeWidth ?? null"
            />
          }
          @case ('text') {
            <text
              [attr.x]="shape.x"
              [attr.y]="shape.y"
              [attr.font-family]="shape.font.family"
              [attr.font-size]="shape.font.size"
              [attr.font-weight]="shape.font.weight"
              [attr.fill]="shape.fill"
              [attr.text-anchor]="shape.align"
              [textContent]="shape.text"
            ></text>
          }
        }
      }
    </svg>
  `,
  styles: `
    :host {
      display: block;
    }
    svg {
      display: block;
      width: 100%;
      height: auto;
    }
  `,
})
export class SceneView {
  readonly scene = input.required<Scene>();
  /** The image's text alternative, unless it is for the eye alone. */
  readonly label = input<string | undefined>(undefined);

  protected readonly shapes = computed((): Drawn[] =>
    this.scene().shapes.map((shape) =>
      shape.kind === 'lines' ? { ...shape, d: pathData(shape.lines) } : shape,
    ),
  );
}
