# Third-party notices

BatteryHub: https://github.com/ferloom/Wireless-Device-Battery-Monitor, GPL-3.0-or-later. Copyright belongs to its authors. The unmodified official batteryhub-json target is built and distributed with its exact corresponding source (batteryhub-source.zip), upstream license (BATTERYHUB-LICENSE) and revision/hash (upstream.json). Consult that source archive for protocol attribution and further notices. Maintainers publish new plugin versions with updated readers. There is no runtime updater; corresponding material is extracted to the per-user bundled directory.

Fly Island plugin SDK: ../sdk, MIT, including the notices in its source. Rust crate dependency licenses are governed by plugins/Cargo.lock and their respective upstream notices. This plugin's original source is GPL-3.0-or-later; see LICENSE.

Since 0.2.0 the official reader, upstream source ZIP, license and revision metadata are embedded in the single plugin EXE. On first use they are extracted together into the per-user bundled/<sha256>/ directory. The plugin source includes build.rs to reproduce embedding. Standard packaging may ship only this EXE, its manifest and license files; no adjacent reader executable is required.

The Windows Core Audio / PolicyConfig adapter is independently implemented Rust interop; it does not compile or link MyFinder/device-battery bridge code. ABI reference (interface/class IDs and vtable order): https://github.com/LizardByte/Sunshine/blob/master/src/platform/windows/PolicyConfig.h . The windows/windows-core crates retain their upstream licenses.
