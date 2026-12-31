# Amanda in a browser

The same Amanda, drawn and voiced on the viewer's own phone: no Unreal, no graphics-card server.
`DESIGN.md` says how the parts fit, `server/README.md` covers hosting, `LICENCES.md` lists third-party material.

    npm ci && npm ci --prefix server
    npm test                  # everything that needs no browser
    npm run build             # dist/, with sizes; fails above 5 MB before her first word
    node server/dev.js        # the whole thing locally, with a pretend Claude and no key

`flock /tmp/amanda-gl.lock node test/app-browser.mjs --run` drives the real page in headless Chromium.
Frame rates there mean nothing: only a real phone's readings count (the page's "Test readings" panel).
`assets/voice/*.bin` is the packed voice model (16 MB). It is committed so a clone runs; repack it rarely.
