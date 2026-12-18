# Fly Island code signing policy

Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org). The Foundation approved Fly Island on December 8, 2026. Trusted CI integration and test signing are in progress. We will identify the first production-signed version here after publication. Through v3.7.1, update packages use Tauri updater signatures only. Check the Windows digital signature on the specific asset to verify its publisher.

Independent marketplace plugins remain outside this Authenticode workflow. Releases follow the [release gate](docs/updater.md#发布前门槛).

[Fly Island](https://github.com/flyl1u/fly-island) is licensed under the [GNU General Public License v3.0](LICENSE).

## Scope and approvals

- Only official Windows artifacts built from a protected version tag in the public repository on GitHub-hosted Windows Actions runners are eligible. We reject locally built submissions. The first request covers the NSIS and MSI variants of the Fly Island executable and the NSIS uninstaller. The second covers both finished installers.
- Test and release signing use separate SignPath policies. Disposable dry-run and test certificates are for validation only. Every public installer, including a beta, must pass the release policy once this workflow goes live.
- Project owner and maintainer [flyl1u](https://github.com/flyl1u) is the authorized committer, reviews outside contributions and manually approves each release signing request. Each team member with signing access must use multifactor authentication for GitHub and SignPath.
- CI verifies Authenticode and compares installed files with the signed payloads. The maintainer's controlled Windows machine verifies the final installers again, signs those same bytes with the existing local Tauri updater key, generates the manifest and checksums, and publishes the reviewed draft. The updater private key stays on that machine.

## Privacy and network access

Fly Island processes local notification and media controls, clipboard history and local agent activity on the device. Agent status hooks use local files or loopback. Optional startup registration is a Windows setting. These local features do not send their data to the project maintainer.

Some features contact outside services to operate. Those services handle requests under their own policies:

- [Application updates](docs/updater.md) are enabled by default and can be disabled under Settings → About. Update checks and downloads use [GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) and the listed mirrors. Opening the plugin market or downloading a plugin may also contact GitHub or a download mirror.
- Weather searches an offline database of mainland Chinese administrative areas first. Open-Meteo receives city queries when local matches are insufficient and coordinates for current conditions and forecasts. Manual location checks use Windows and IP lookup in parallel. Automatic location is off by default and uses IP lookup only. IP lookup tries PCOnline (`whois.pconline.com.cn`) and IPIP (`myip.ipip.net`) directly, then IP.SB (`api.ip.sb`) and IPWHOIS (`ipwho.is`) as needed. If the offline database cannot match Windows coordinates to a place, Weather sends them to BigDataCloud (`api.bigdatacloud.net`), then to OpenStreetMap Nominatim (`nominatim.openstreetmap.org`) if needed.
- Translation sends the selected text to the configured translation service or a free provider such as [Google](https://policies.google.com/privacy) or [MyMemory](https://mymemory.translated.net/terms-and-conditions). [Mail](docs/mail.md) connects to the IMAP server for the mailbox configured by the user.
- Online lyric lookups are enabled by default, can be disabled under Settings → Music and may send track metadata to providers such as [Apple Music](https://www.apple.com/legal/privacy/), [QQ Music](https://privacy.qq.com/), [NetEase Cloud Music](https://st.music.163.com/official-terms/privacy), [Kugou](https://www.kugou.com/about/privacy.html) or [LRCLIB](https://lrclib.net/). Agent account and usage integrations contact the respective agent service or the configured relay when used. See the [agent setup and usage documentation](docs/agent-status-hooks.md).

## Security contact

Email [the maintainer](mailto:zzliu93@gmail.com) privately about suspected vulnerabilities or signing incidents. Use [GitHub Issues](https://github.com/flyl1u/fly-island/issues) for general questions without publishing private data or vulnerability details.
