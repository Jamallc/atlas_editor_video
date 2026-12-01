import { describe, it, expect } from 'vitest';
import { parseTime, formatTimecode, interpolateKeyframes, fitFactor, toHex, convertFrames } from '@atlas/shared';

describe('tempo', () => {
  it('converte entradas variadas para frames', () => {
    expect(parseTime(12.5, 30)).toBe(375);
    expect(parseTime('12.5s', 30)).toBe(375);
    expect(parseTime('300f', 30)).toBe(300);
    expect(parseTime('1:02.5', 30)).toBe(1875);
    expect(parseTime('00:00:01:15', 30)).toBe(45);
    expect(parseTime('500ms', 24)).toBe(12);
    expect(() => parseTime('abc', 30)).toThrow();
  });
  it('formata timecode e converte fps', () => {
    expect(formatTimecode(45, 30)).toBe('00:00:01:15');
    expect(convertFrames(30, 30, 60)).toBe(60);
    expect(convertFrames(25, 25, 24)).toBe(24);
  });
});

describe('animação e geometria', () => {
  it('interpola keyframes com easing', () => {
    const k = [
      { frame: 0, value: 1, easing: 'linear' as const },
      { frame: 10, value: 2, easing: 'linear' as const },
    ];
    expect(interpolateKeyframes(k, 5)).toBeCloseTo(1.5);
    expect(interpolateKeyframes(k, -3)).toBe(1);
    expect(interpolateKeyframes(k, 99)).toBe(2);
    expect(interpolateKeyframes([{ ...k[0], easing: 'hold' }, k[1]], 9)).toBe(1);
  });
  it('encaixa mídia no quadro', () => {
    expect(fitFactor(1280, 720, 1920, 1080)).toBeCloseTo(1.5);
    expect(fitFactor(1080, 1920, 1920, 1080)).toBeCloseTo(0.5625);
  });
  it('normaliza cores', () => {
    expect(toHex('amarelo')).toBe('#ffd60a');
    expect(toHex('#FFF')).toBe('#ffffff');
  });
});
