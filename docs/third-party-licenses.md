# Third-party licenses

## AreaCity-JsSpider-StatsGov (MIT)

`src-tauri/src/weather/china_cities.tsv` includes 3,209 mainland Chinese division names, administrative codes, pinyin, and representative points from [AreaCity 2025.251231.260403](https://github.com/xiangyuecn/AreaCity-JsSpider-StatsGov/releases/tag/2025.251231.260403), published under the project's MIT license. The release integrates names and codes from the National Geographic Names Database, Tencent Maps, and Amap, and reports the point coordinates from Amap in GCJ-02. The vendored file includes the points and hierarchy. The installer ships the notice at `licenses/areacity/LICENSE.txt`. [MIT notice](../src-tauri/src/weather/LICENSE-areacity.txt)

To regenerate the table, extract `ok_data_level3.csv` and `ok_geo.csv` from that release into one directory and run `python scripts/generate-china-weather-cities.py <directory>`. The script joins the point records, removes synthetic duplicates, derives pinyin initials, and iteratively converts GCJ-02 coordinates into approximate WGS-84 coordinates. Both source CSV files are read only at generation time.

## LobeHub brand marks (MIT)

The Claude, OpenAI and DeepSeek marks in `src/assets/brands/marks/claude.svg`, `codex.svg` and `deepseek.svg` are adapted from [LobeHub Icons](https://github.com/lobehub/lobe-icons), `packages/static-svg/icons/`. Small-size stroke weights are adjusted and DeepSeek's interior is filled white. The MIT notice is included in [LICENSE-lobe-icons.txt](../src/assets/brands/marks/LICENSE-lobe-icons.txt). Brand names and trademarks remain the property of their respective owners. These marks identify the corresponding apps in the quota indicator.

## xiaotang-daozai office messenger windows

The DingTalk / Feishu / WeCom main-window rules and wake routes in `src-tauri/src/office_im/client.rs` (including the Feishu tray relaunch) are adapted from [Renly1994/xiaotang-daozai](https://github.com/Renly1994/xiaotang-daozai), `src/messenger/desktop.rs` and `src/messenger/windows.rs`, under the MIT License below. The DingTalk, Feishu and WeCom tile icons are taken from the same project's `assets/calendar/`.

## xiaotang-daozai quota adapters

The Kimi Code usage parsing in `src-tauri/src/agent_status/kimi_usage.rs` and the Z Code credential decryption and plan / trial usage reading in `src-tauri/src/agent_status/zcode_credentials.rs` and `zcode_usage.rs` are adapted from [Renly1994/xiaotang-daozai](https://github.com/Renly1994/xiaotang-daozai), `src/quota.rs` and `src/zcode_quota.rs`, under the MIT License below.

## xiaotang-daozai OTP detection

The weighted verification-code detector in `src-tauri/src/mail/otp.rs` and its regression tests are adapted from [Renly1994/xiaotang-daozai](https://github.com/Renly1994/xiaotang-daozai), `src/otp.rs`. The reference credits pulse-mail (MIT) for keyword and shape scoring rules. Only the algorithm is reused.

The same MIT notice also covers these adapted algorithms (no source UI is reused):

- `src-tauri/src/lyrics/{qqmusic,kugou_cache,soda_cache,soda_lmdb,soda_msgpack}.rs`: QQ lyric protocol and read-only music-cache parsing, from the reference's `lyrics.rs`, `kugou_cache.rs` and `soda_cache.rs`.
- `plugins/doubao/src/main.rs`: quota parsing and private-browser login, from `doubao_quota.rs` and `doubao_login.rs`.
- `plugins/grok-bot/src/main.rs`, `plugins/zcode/src/main.rs`: local credential formats, request checksum and quota parsing, from `grok_quota.rs` and `zcode_quota.rs`.
- `plugins/gemini/src/main.rs`, `plugins/sdk/src/lib.rs`: quota response and local credential / DPAPI format references, from `gemini_quota.rs` and `native_auth.rs`.
- `plugins/office-im/src/main.rs`: window identification and shell notification algorithms, from `messenger/desktop.rs`.

插件包附带本声明；所有界面仍由宿主组件实现。Plugin archives include this notice; all UI remains implemented by host components.

```text
MIT License

Copyright (c) 2026 小唐的Token and Daozai contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## H0308/taskbar-lyrics-displayer (Apache License 2.0)

The lyric matching in `src-tauri/src/lyrics/scoring.rs` and `src-tauri/src/lyrics/artist_match.rs` (title normalization, Jaro-Winkler similarity, artist alias parsing and one-to-one artist assignment, version tags, the score threshold and the search keyword variants) is adapted from [H0308/taskbar-lyrics-displayer](https://github.com/H0308/taskbar-lyrics-displayer), `src/lyric/lyric_matching.cpp`, which is licensed under the Apache License, Version 2.0. The code was rewritten in Rust and changed (duration is a hard constraint, only versions that change the recording count, the album only breaks ties). No source file was copied verbatim, and the original copyright notices of that project continue to apply to the adapted ideas.

You may obtain a copy of the license at <https://www.apache.org/licenses/LICENSE-2.0>. Unless required by applicable law or agreed to in writing, software distributed under the License is distributed on an "AS IS" BASIS, WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
