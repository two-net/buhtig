import {
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { comparisonPath } from '../compare/route';
import { Dialog } from '../dialog/dialog';
import { Icon } from '../icon/icon';
import { Motion } from '../motion/motion';
import { KINDS, LABEL, problemMessage, resourceName } from '../search/messages';
import { Resource, dashboardPath, isUnfinished, parse } from '../search/parse';
import { Hint, SHAKE } from '../search/search';
import {
  COMPARE,
  COMPARE_PLACEHOLDERS,
  compareHeading,
  compareKindOnly,
  compareWithItself,
} from './messages';

let count = 0;

/**
 * The search box of the dialog that asks what to compare a dashboard's `resource` with
 * (FR-COMP-02). It takes what the search box takes, and says what the input names as the user
 * types, as it does (FR-SRCH-09). It turns away a resource of the other kind, or the dashboard's
 * own, saying why, and shakes as it does on Enter (FR-ANIM-09). It opens no dashboard: it gives
 * the resource it takes as `chosen`.
 */
@Component({
  selector: 'app-compare-search',
  imports: [Icon],
  template: `
    <form class="search-form" novalidate (submit)="choose($event)">
      <div class="row">
        <div #box class="search">
          <app-icon name="search" />
          <input
            #input
            type="search"
            name="q"
            inputmode="url"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            enterkeyhint="go"
            [attr.aria-label]="LABEL"
            [placeholder]="placeholder()"
            [value]="query()"
            [attr.aria-invalid]="message() ? 'true' : null"
            [attr.aria-describedby]="id"
            (input)="edit(input.value)"
          />
        </div>
        <button class="btn primary lg" type="submit">{{ COMPARE }}</button>
      </div>
      @let said = hint();
      <div
        class="search-msg"
        [class.err]="message() || (said && 'problem' in said)"
        [class.blank]="!message() && !said"
        [id]="id"
      >
        @if (message(); as message) {
          <app-icon name="alert" /><span role="alert">{{ message }}</span>
        } @else {
          <span class="hint" role="status">
            @if (said && 'problem' in said) {
              <app-icon name="alert" /><span>{{ said.problem }}</span>
            } @else if (said) {
              <app-icon [name]="said.icon" /><span>{{ said.kind }}</span
              ><strong>{{ said.name }}</strong>
            }
          </span>
        }
      </div>
    </form>
  `,
})
export class CompareSearch {
  private readonly motion = inject(Motion);
  private readonly input = viewChild.required<ElementRef<HTMLInputElement>>('input');
  private readonly box = viewChild.required<ElementRef<HTMLElement>>('box');

  /** The dashboard's resource, with the names as GitHub spells them. */
  readonly resource = input.required<Resource>();
  /** The resource that it takes, on Enter or "Compare". */
  readonly chosen = output<Resource>();

  protected readonly id = `compare-search-${count++}`;
  protected readonly query = signal('');
  /** Why it takes nothing, once Enter is pressed, until the input is edited. */
  protected readonly message = signal<string | undefined>(undefined);
  protected readonly placeholder = computed(() => COMPARE_PLACEHOLDERS[this.resource().kind]);

  /**
   * What the input names, or why it names nothing or the dashboard takes none such, as the user
   * types. Nothing while it is empty or the beginning of a URL.
   */
  protected readonly hint = computed((): Hint | undefined => {
    const query = this.query();
    const parsed = parse(query);
    if (!parsed.ok) {
      return isUnfinished(query) || parsed.problem.kind === 'empty'
        ? undefined
        : { problem: problemMessage(parsed.problem) };
    }
    const resource = parsed.resource;
    const refused = this.refusal(resource);
    return refused !== undefined
      ? { problem: refused }
      : {
          icon: resource.kind === 'repository' ? 'repo' : 'org',
          kind: KINDS[resource.kind],
          name: resourceName(resource),
        };
  });

  protected edit(value: string): void {
    this.query.set(value);
    this.message.set(undefined);
  }

  protected choose(event: Event): void {
    event.preventDefault();
    const parsed = parse(this.query());
    const refused = parsed.ok ? this.refusal(parsed.resource) : problemMessage(parsed.problem);
    if (!parsed.ok || refused !== undefined) {
      this.message.set(refused);
      const box = this.box().nativeElement;
      if (this.motion.full() && typeof box.animate === 'function') {
        box.animate(SHAKE, { duration: 280, easing: 'ease-in-out' });
      }
      this.input().nativeElement.focus();
      return;
    }
    this.message.set(undefined);
    this.chosen.emit(parsed.resource);
  }

  /**
   * Why the dashboard's resource compares with no `other`, if it does not: it is of the other
   * kind, or the same.
   */
  private refusal(other: Resource): string | undefined {
    const resource = this.resource();
    const path = dashboardPath(resource);
    if (other.kind !== resource.kind) {
      return compareKindOnly(resource.kind);
    }
    return dashboardPath(other).toLowerCase() === path.toLowerCase()
      ? compareWithItself(path.slice(1))
      : undefined;
  }

  protected readonly LABEL = LABEL;
  protected readonly COMPARE = COMPARE;
}

/**
 * The button that compares a dashboard's resource with another (FR-COMP-02), and the dialog it
 * opens, which asks for the other with a search box. The one it takes opens the comparison, with
 * the dashboard's resource first (FR-COMP-01).
 */
@Component({
  selector: 'app-compare-button',
  imports: [CompareSearch, Dialog, Icon],
  template: `
    <button type="button" class="btn ghost sm" aria-haspopup="dialog" (click)="open.set(true)">
      <app-icon name="compare" />{{ COMPARE }}
    </button>
    @if (open()) {
      <app-dialog [heading]="heading()" (closed)="open.set(false)">
        <div class="cmp-search">
          <app-compare-search [resource]="resource()" (chosen)="compare($event)" />
        </div>
      </app-dialog>
    }
  `,
})
export class CompareButton {
  private readonly router = inject(Router);

  /** The dashboard's resource, with the names as GitHub spells them. */
  readonly resource = input.required<Resource>();

  protected readonly open = signal(false);
  protected readonly heading = computed(() =>
    compareHeading(dashboardPath(this.resource()).slice(1)),
  );

  protected async compare(other: Resource): Promise<void> {
    this.open.set(false);
    await this.router.navigateByUrl(comparisonPath(this.resource(), other));
  }

  protected readonly COMPARE = COMPARE;
}
