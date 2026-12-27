import { describe, it, expect } from 'vitest';
import { describeHero } from './hero-display';

describe('describeHero', () => {
  it('names a hero from its Talishar id and finds its portrait', () => {
    const hero = describeHero('kano_dracai_of_aether');
    expect(hero.name).toBe('Kano, Dracai of Aether');
    expect(hero.cardUniqueId).toBeTruthy();
  });

  it('tells a young hero from its adult form', () => {
    expect(describeHero('kano').name).toBe('Kano');
    expect(describeHero('kano').cardUniqueId).not.toBe(describeHero('kano_dracai_of_aether').cardUniqueId);
  });

  it('uses the stylized portrait when one exists', () => {
    expect(describeHero('viserai').portraitUrl).toMatch(/\/viserai\/public$/);
  });

  it('knows a hero whose name has letters Talishar spells differently', () => {
    const jarl = describeHero('jarl_vetreidi');
    expect(jarl.name).toBe('Jarl Vetreiði');
    expect(jarl.cardUniqueId).toBeTruthy();
  });

  it('uses the curated spelling of a hero name', () => {
    expect(describeHero('dash_io').name).toBe('Dash I/O');
  });

  it('still gives a readable name for a hero it does not know', () => {
    expect(describeHero('some_new_hero')).toEqual({
      id: 'some_new_hero', name: 'Some New Hero', portraitUrl: null, cardUniqueId: null,
      classes: [], talents: [],
    });
  });

  it("knows a hero's class and talent", () => {
    const nuu = describeHero('nuu_alluring_desire');
    expect(nuu.classes).toEqual(['assassin']);
    expect(nuu.talents).toEqual(['mystic']);
    expect(describeHero('kano').classes).toEqual(['wizard']);
    expect(describeHero('kano').talents).toEqual([]);
  });
});
