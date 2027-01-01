# [Traccar Web Interface](https://www.traccar.org)

## Overview

This fork provides the web interface for the Traccar game server. It adds
participant badges, a role-specific Game page, game alerts, proximity overlays,
shared drawings, and multi-device replay. Players know it as "Fang mi wet chasch"
(FMWC); the server fills in the name (`${title}`, `${shortTitle}` in `index.html`
and the manifest).

The icons in `public/` and `src/resources/images/logo.webp` are made from the
originals of the logo, which are not in this repository. In
`maskable-icon-512x512.png` everything that matters lies in the middle 80 %,
because phones cut the rest.

The page tells the phone app around it with messages (`NativeInterface.js`) who is
signed in (`login`, `logout`) and when to read its configuration again (`game`,
`src/game/phoneConfig.js`).

The server pins the web revision used in each build. See the server's
[development instructions](https://github.com/azamuner97/fmwc-server/blob/project/AGENTS.md)
for local setup and verification. Upstream web build documentation is available
on the [Traccar website](https://www.traccar.org/build-web-app/).

## Team

- Anton Tananaev ([anton@traccar.org](mailto:anton@traccar.org))
- Andrey Kunitsyn ([andrey@traccar.org](mailto:andrey@traccar.org))

## License

    Apache License, Version 2.0

    Licensed under the Apache License, Version 2.0 (the "License");
    you may not use this file except in compliance with the License.
    You may obtain a copy of the License at

        http://www.apache.org/licenses/LICENSE-2.0

    Unless required by applicable law or agreed to in writing, software
    distributed under the License is distributed on an "AS IS" BASIS,
    WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
    See the License for the specific language governing permissions and
    limitations under the License.
