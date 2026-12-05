; NSIS installer hooks for Fly Island's identifier migration.
; The former manufacturer key is read only here so an automatic update keeps the
; existing install directory and one uninstall entry. The old key is removed after
; the new template has written its own registration.
!define LEGACY_MANUFACTURER "focusd"
!define CURRENT_MANUFACTURER "flyisland"
!define LEGACY_STARTUP_VALUE "FocuSD Island"
!define RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define STARTUP_VALUE "Fly Island"
; Set by an uninstall that removed the Run value, read back by the next install.
!define RESTORE_STARTUP_MARKER "RestoreLaunchAtStartup"

!macro NSIS_HOOK_PREINSTALL
  ; Tauri's template derives Software\\<manufacturer>\\<product> from the
  ; identifier. Reuse the former location when it is still registered.
  ; The template has already run SetOutPath $INSTDIR, so the output path must follow
  ; the switch: otherwise File writes into the old default directory while the
  ; resource folders are created in the reused one, and v3.2.9 stopped on
  ; "Error opening file for writing ... media-plugins\BetterNCMII.dll" for every
  ; upgrade. A registered directory the user has since moved or deleted is ignored.
  ReadRegStr $0 SHCTX "Software\${LEGACY_MANUFACTURER}\fly-island" ""
  ${If} $0 != ""
  ${AndIf} ${FileExists} "$0\${MAINBINARYNAME}.exe"
    StrCpy $INSTDIR $0
    SetOutPath $INSTDIR
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Show the requested publisher in Windows' installed-apps list.
  WriteRegStr SHCTX "${UNINSTKEY}" "Publisher" "flyl1u"
  ; The new registration is authoritative; remove the stale manufacturer branch.
  DeleteRegKey HKCU "Software\${LEGACY_MANUFACTURER}"
  ; Upgrading from a downloaded installer offers "Uninstall before installing" by default,
  ; and that uninstall runs without /UPDATE, so it removed the Run value and the island
  ; stopped starting at sign-in. Register it again for this installation. Windows' own
  ; Startup Apps state is kept by the uninstall, so a disabled entry stays disabled.
  ReadRegStr $0 HKCU "${MANUPRODUCTKEY}" "${RESTORE_STARTUP_MARKER}"
  ${If} $0 == "1"
    ReadRegStr $1 HKCU "${RUN_KEY}" "${STARTUP_VALUE}"
    ${If} $1 == ""
      WriteRegStr HKCU "${RUN_KEY}" "${STARTUP_VALUE}" '"$INSTDIR\${MAINBINARYNAME}.exe" --autostart'
    ${EndIf}
    DeleteRegValue HKCU "${MANUPRODUCTKEY}" "${RESTORE_STARTUP_MARKER}"
  ${EndIf}
!macroend

; "Delete the application data" also takes the island's AI hooks out of the Codex and
; Claude Code configs, which would otherwise call scripts that no longer exist (#80).
; Before the template deletes the executable, and never for an update's uninstall.
; The executable removes only entries it wrote itself (agent_status/uninstall.rs).
!macro NSIS_HOOK_PREUNINSTALL
  ; The generated template removes the product-name value (fly-island); the
  ; migration contract uses the title shown to users, so clean both spellings.
  ${If} $UpdateMode <> 1
    ; Remember launch at startup for the next install (an upgrade that uninstalls first,
    ; or a reinstall that kept the application data). "Delete the application data"
    ; removes this key, marker included, after this hook.
    ReadRegStr $0 HKCU "${RUN_KEY}" "${STARTUP_VALUE}"
    ReadRegStr $1 HKCU "${RUN_KEY}" "${LEGACY_STARTUP_VALUE}"
    ${If} "$0$1" != ""
      WriteRegStr HKCU "${MANUPRODUCTKEY}" "${RESTORE_STARTUP_MARKER}" "1"
    ${EndIf}
    DeleteRegValue HKCU "${RUN_KEY}" "${STARTUP_VALUE}"
    DeleteRegValue HKCU "${RUN_KEY}" "${LEGACY_STARTUP_VALUE}"
  ${EndIf}
  ${If} $DeleteAppDataCheckboxState = 1
  ${AndIf} $UpdateMode <> 1
  ${AndIf} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
    ExecWait '"$INSTDIR\${MAINBINARYNAME}.exe" --remove-agent-hooks'
  ${EndIf}
!macroend
