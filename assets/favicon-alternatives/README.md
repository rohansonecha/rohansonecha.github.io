# Favicon alternatives

The live favicon is the R from Goudy Initialen (Frederic W. Goudy's floriated initials, digitised by Dieter Steffmann, 1001Fonts FFC licence): a framed, floriated drop cap. `goudy-initialen-r.svg` is its plain-ink source (#2b2b2b). Below 48 px it loses its detail.

A solid alternative is the R from Rothenburg Decorative (Dieter Steffmann, 1001Fonts FFC licence): a blackletter R in vines. It was live in PR #35.

- `rothenburg-decorative-r.svg`: the R, with the light/dark style already in it.
- `rothenburg-favicon.ico`: 16 and 32 px, ink on #fffbf4.
- `rothenburg-apple-touch-icon.png`: 180x180 home-screen icon on #fffbf4.

To switch: copy them over `/favicon.svg`, `/favicon.ico` and `/apple-touch-icon.png`.

Any favicon.svg needs `<style>path{fill:#2b2b2b}@media (prefers-color-scheme:dark){path{fill:#f5f0e8}}</style>` and no `fill` attribute on its paths.

Options compared: https://claude.ai/artifact/KkaQTbdrjNF83nLYNWMByN
