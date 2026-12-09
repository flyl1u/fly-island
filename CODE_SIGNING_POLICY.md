# Fly Island code signing policy

Free code signing provided by [SignPath.io](https://signpath.io), certificate by [SignPath Foundation](https://signpath.org). Signing is planned and depends on Foundation approval. Check the Windows digital signature on a specific release asset to verify its publisher.

The current updater and plugin publishing process is separate from this planned Authenticode workflow; releases follow the [release gate](docs/updater.md#发布前门槛).

[Fly Island](https://github.com/flyl1u/fly-island) is licensed under the [GNU General Public License v3.0](LICENSE).

## Scope and approvals

- Only official Windows release artifacts built from a version tag in the public repository on GitHub-hosted Windows Actions runners are eligible. The intended scope covers the Fly Island executable and its NSIS and MSI installers.
- Project owner and maintainer [flyl1u](https://github.com/flyl1u) is the authorized committer, reviews outside contributions and manually approves each release signing request. Each team member with signing access must use multifactor authentication for GitHub and SignPath.
- Releases use the final files returned by SignPath. After verifying the Authenticode signatures, the release workflow creates Tauri updater signatures and the update manifest from those same files. Signing credentials remain in protected services or environments.

## Privacy and network access

Fly Island processes local notification and media controls, clipboard history and local agent activity on the device. Agent status hooks use local files or loopback. Optional startup registration is a Windows setting. These local features do not send their data to the project maintainer.

Some features contact outside services to operate. Those services handle requests under their own policies:

- [Application updates](docs/updater.md) are enabled by default and can be disabled under Settings → About. Update checks and downloads use [GitHub](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement) and the listed mirrors. Opening the plugin market or downloading a plugin may also contact GitHub or a download mirror.
- Weather uses city searches or coordinates with [Open-Meteo](https://open-meteo.com/en/terms) and [OpenStreetMap](https://osmfoundation.org/wiki/Privacy_Policy). If the user requests automatic location and Windows cannot provide it, the location lookup can fall back to [IPWHOIS](https://ipwhois.io/privacy).
- Translation sends the selected text to the configured translation service or a free provider such as [Google](https://policies.google.com/privacy) or [MyMemory](https://mymemory.translated.net/terms-and-conditions). [Mail](docs/mail.md) connects to the IMAP server for the mailbox configured by the user.
- Online lyric lookups are enabled by default, can be disabled under Settings → Music and may send track metadata to providers such as [Apple Music](https://www.apple.com/legal/privacy/), [QQ Music](https://privacy.qq.com/), [NetEase Cloud Music](https://st.music.163.com/official-terms/privacy), [Kugou](https://www.kugou.com/about/privacy.html) or [LRCLIB](https://lrclib.net/). Agent account and usage integrations contact the respective agent service or the configured relay when used. See the [agent setup and usage documentation](docs/agent-status-hooks.md).

## Security contact

Email [the maintainer](mailto:zzliu93@gmail.com) privately about suspected vulnerabilities or signing incidents. Use [GitHub Issues](https://github.com/flyl1u/fly-island/issues) for general questions without publishing private data or vulnerability details.
