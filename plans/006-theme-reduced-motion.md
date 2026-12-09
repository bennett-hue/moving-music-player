# 006 Reduced motion in the theme

Status: open. Blocking: none. TOUCHES-DS: the theme's base.css. Needs the theme's source.

## Problem

Detector G-9: no `prefers-reduced-motion` query anywhere in the theme's CSS (base, chrome, home, inner, garlic, player). The Scroll (`tv/template.html`) already has one. The theme's motion is small: hover lifts on cards and album crates, for example `assets/css/mm/home.css:160` `.acard .crate a:hover,.acard .crate a:focus-visible{transform:translateY(-3px) rotate(0deg);...}`.

## Target

At the end of the theme's base.css:

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition-duration: .01ms !important; animation-duration: .01ms !important; animation-iteration-count: 1 !important; scroll-behavior: auto !important; }
}
```

## Steps

1. Add the block to the theme's base.css (loaded on every page).
2. Upload the theme through Ghost Admin, keeping the previous zip.

## Scope bounds

No change for visitors who have not asked for reduced motion.

## Verification

Playwright with `reducedMotion: 'reduce'`: hover a songbook cover and confirm no transition; without it, the lift still plays.
