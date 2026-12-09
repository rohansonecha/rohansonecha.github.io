# Favicon alternatives

The live favicon is the R from Rothenburg Decorative (Dieter Steffmann, 1001Fonts FFC licence).

A solid alternative is the R from Goudy Initialen (Frederic W. Goudy's floriated initials, digitised by Dieter Steffmann, 1001Fonts FFC licence): a framed, floriated drop cap.

- `goudy-initialen-r.svg`: the R, ink #2b2b2b.
- `goudy-apple-touch-icon.png`: 180x180 home-screen icon on #fffbf4.

To switch: replace `/apple-touch-icon.png` with `goudy-apple-touch-icon.png`, and rebuild `/favicon.svg` and `/favicon.ico` from `goudy-initialen-r.svg`. Below 48 px the Goudy R loses its detail.

The rebuilt favicon.svg needs `<style>path{fill:#2b2b2b}@media (prefers-color-scheme:dark){path{fill:#f5f0e8}}</style>`, as in the live one.

Options compared: https://claude.ai/artifact/KkaQTbdrjNF83nLYNWMByN
