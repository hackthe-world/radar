# Radar design QA

## Visual truth

- Source: `C:\Users\IND_IS~1\AppData\Local\Temp\codex-clipboard-20fbdb5c-1a7c-48c8-b57b-c766ca2f7425.png`
- Browser-rendered implementation: `C:\Users\IND_is_Here\Documents\Codex\2026-08-01\b\work\radar-final-desktop-icons2.png`
- Equal-scale comparison: `C:\Users\IND_is_Here\Documents\Codex\2026-08-01\b\work\radar-comparison-icons.png`
- Responsive implementation: `C:\Users\IND_is_Here\Documents\Codex\2026-08-01\b\work\radar-final-mobile-icons.png`
- State: signed-out homepage hero
- Viewport: 1672 x 909 CSS pixels at device scale factor 1
- Source and implementation dimensions: 1672 x 909 pixels; no normalization or cropping

The supplied hero image is the visual source of truth. The comparison keeps the
same viewport, split layout, navigation, terminal composition, CTA hierarchy,
and proof-row density. The full-resolution source and implementation were also
inspected separately so text and icon details were not judged only from the
reduced side-by-side image.

## Findings

- P0: none
- P1: none
- P2: none
- P3: the browser's terminal type weight and the vendored Lucide icon contours
  differ slightly from the bitmap prototype. The layout and semantic silhouettes
  remain equivalent.

The prototype's overstated check count, `security-audit`, `login`, and
exploitation claims were intentionally replaced with the repository-approved
product terms and conservative `15+ checks` claim. This is a copy-contract
constraint, not a visual mismatch; the original spacing and hierarchy remain
intact.

## Comparison history

1. Removed the extra kicker and aligned hero scale, columns, and outer padding.
2. Matched heading line-height, command field, CTA, proof pills, terminal chrome,
   and terminal-row spacing.
3. Corrected accent placement, CSP/SRI labels, capitalization, and grade strip.
4. Replaced stale claims and banned terminology while preserving line lengths.
5. Replaced CSS/text icon approximations with five vendored Lucide SVG assets
   carrying their ISC attribution, then rebuilt and captured the final state.

## Interaction QA

- `/`: catalogue-backed homepage rendered in Chrome; initial console log had no
  errors.
- `/scan/:id`: an `example.com` scan was created through the local API and its
  real report, score, expiry, filters, findings, evidence, and guidance rendered.
- `/account`: signed-out/local-unavailable state rendered without exposing an
  exception; nullable Clerk email uses `Signed-in account`.
- `/plus`: early-access form rendered and the local unavailable response was
  presented as a handled state.
- Missing report: request ID and user-safe unavailable state rendered.
- Responsive: the homepage was checked at a 500 x 844 Chrome viewport with no
  clipped controls or horizontal overflow.

The production origin returned Cloudflare 522 during QA, so authenticated live
end-to-end verification was not possible and no production deploy was attempted.

## Final result

passed
