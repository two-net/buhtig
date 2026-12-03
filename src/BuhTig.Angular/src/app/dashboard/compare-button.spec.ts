import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import type { MockInstance } from 'vitest';
import { Resource } from '../search/parse';
import { CompareButton } from './compare-button';
import { COMPARE, compareHeading, compareKindOnly, compareWithItself } from './messages';

@Component({
  imports: [CompareButton],
  template: `<app-compare-button [resource]="resource()" />`,
})
class Host {
  readonly resource = signal<Resource>({ kind: 'repository', owner: 'acme', repo: 'widget' });
}

describe('CompareButton (FR-COMP-02)', () => {
  let fixture: ComponentFixture<Host>;
  let navigateByUrl: MockInstance<Router['navigateByUrl']>;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    navigateByUrl = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fixture = TestBed.createComponent(Host);
    // Attached, so that what is in the dialog can take the focus.
    document.body.append(fixture.nativeElement);
    await fixture.whenStable();
  });

  afterEach(() => {
    (fixture.nativeElement as HTMLElement).remove();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const dialog = () => element().querySelector('[role="dialog"]');
  const input = () => dialog()!.querySelector<HTMLInputElement>('input')!;
  const said = () =>
    dialog()!.querySelector('.search-msg')?.textContent?.replace(/\s+/g, ' ').trim();

  async function open(): Promise<void> {
    element().querySelector<HTMLButtonElement>('button')!.click();
    await fixture.whenStable();
  }

  async function type(value: string): Promise<void> {
    input().value = value;
    input().dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }

  async function submit(): Promise<void> {
    input().form!.requestSubmit();
    await fixture.whenStable();
  }

  it('opens a dialog that asks what to compare the resource with', async () => {
    const button = element().querySelector('button')!;
    expect([button.textContent?.trim(), button.getAttribute('aria-haspopup')]).toEqual([
      COMPARE,
      'dialog',
    ]);
    expect(dialog()).toBeNull();
    await open();
    expect(dialog()?.querySelector('h2')?.textContent).toBe(compareHeading('acme/widget'));
    expect(document.activeElement).toBe(input());
    expect(dialog()?.querySelector('button[type="submit"]')?.textContent?.trim()).toBe(COMPARE);
  });

  it('says what the input names as the user types, as the search box does (FR-SRCH-09)', async () => {
    await open();
    await type('github.com/other/gadget');
    expect(
      [...dialog()!.querySelectorAll('.hint span, .hint strong')].map((part) => part.textContent),
    ).toEqual(['Repository', 'other/gadget']);
    await type('https://gitlab.com/x');
    expect(said()).toBe('BuhTig supports github.com URLs only.');
    await type('');
    expect(said()).toBe('');
  });

  it('turns away a resource of the other kind, or the same one, saying why', async () => {
    await open();
    await type('acme');
    expect(said()).toBe(compareKindOnly('repository'));
    await type('github.com/ACME/Widget');
    expect(said()).toBe(compareWithItself('acme/widget'));
    await submit();
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toBe(
      compareWithItself('acme/widget'),
    );
    expect(input().getAttribute('aria-invalid')).toBe('true');
    expect(navigateByUrl).not.toHaveBeenCalled();
    expect(dialog()).not.toBeNull();
  });

  it('opens the comparison with the dashboard’s resource first, and closes', async () => {
    await open();
    await type('https://github.com/other/gadget/pulls');
    await submit();
    expect(navigateByUrl).toHaveBeenCalledExactlyOnceWith('/-/compare/acme/widget...other/gadget');
    expect(dialog()).toBeNull();
  });

  it('compares an organization with another organization', async () => {
    fixture.componentInstance.resource.set({ kind: 'organization', org: 'acme' });
    await fixture.whenStable();
    await open();
    await type('acme/widget');
    expect(said()).toBe(compareKindOnly('organization'));
    await type('other');
    await submit();
    expect(navigateByUrl).toHaveBeenCalledExactlyOnceWith('/-/compare/acme...other');
  });
});
