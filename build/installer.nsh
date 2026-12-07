!include "getProcessInfo.nsh"
Var pid

!macro customHeader
  !ifndef BUILD_UNINSTALLER
    Var guardRoot
    Var guardPrevAppDir
    Var guardDataBackupDir
    Var guardPendingFlag
    Var guardBackupDone
    Var guardOldInstDir
    Var guardOldVersion
    Var guardInstallCompleted
    Var guardTickCount

    Function GuardBackupBeforeInstall
      ${if} $guardBackupDone == "1"
        Return
      ${endif}
      StrCpy $guardBackupDone "1"

      # Read previous install location and version while SHELL_CONTEXT matches target install mode
      ReadRegStr $guardOldInstDir SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
      ${if} $guardOldInstDir == ""
        ReadRegStr $guardOldInstDir HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
      ${endif}
      ${if} $guardOldInstDir == ""
        ReadRegStr $guardOldInstDir HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
      ${endif}
      ${if} $guardOldInstDir == ""
      ${andIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
        StrCpy $guardOldInstDir "$INSTDIR"
      ${endif}

      ReadRegStr $guardOldVersion SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
      ${if} $guardOldVersion == ""
        ReadRegStr $guardOldVersion HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
      ${endif}
      ${if} $guardOldVersion == ""
        ReadRegStr $guardOldVersion HKLM "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
      ${endif}
      ${if} $guardOldVersion == ""
        StrCpy $guardOldVersion "unknown"
      ${endif}

      # Electron always stores user data in per-user AppData
      ${if} $installMode == "all"
        SetShellVarContext current
      ${endif}

      StrCpy $guardRoot "$LOCALAPPDATA\${APP_FILENAME}\install-guard"
      StrCpy $guardPrevAppDir "$guardRoot\previous-app"
      StrCpy $guardDataBackupDir "$guardRoot\data-backup"
      StrCpy $guardPendingFlag "$guardRoot\pending-install.flag"

      CreateDirectory "$guardRoot"
      CreateDirectory "$guardDataBackupDir"

      # 1. Backup existing user data (electron-store config.json + attachments) safely
      ${if} ${FileExists} "$APPDATA\${APP_PACKAGE_NAME}\config.json"
        DetailPrint "Backing up existing user data..."
        RMDir /r "$guardDataBackupDir\${APP_PACKAGE_NAME}.prev"
        ${if} ${FileExists} "$guardDataBackupDir\${APP_PACKAGE_NAME}\config.json"
          Rename "$guardDataBackupDir\${APP_PACKAGE_NAME}" "$guardDataBackupDir\${APP_PACKAGE_NAME}.prev"
        ${endif}
        CreateDirectory "$guardDataBackupDir\${APP_PACKAGE_NAME}"
        ClearErrors
        CopyFiles /SILENT "$APPDATA\${APP_PACKAGE_NAME}\*" "$guardDataBackupDir\${APP_PACKAGE_NAME}"
        ${if} ${errors}
          ClearErrors
          ${if} ${FileExists} "$guardDataBackupDir\${APP_PACKAGE_NAME}.prev\config.json"
            RMDir /r "$guardDataBackupDir\${APP_PACKAGE_NAME}"
            Rename "$guardDataBackupDir\${APP_PACKAGE_NAME}.prev" "$guardDataBackupDir\${APP_PACKAGE_NAME}"
          ${endif}
        ${else}
          RMDir /r "$guardDataBackupDir\${APP_PACKAGE_NAME}.prev"
        ${endif}

        # Also keep a local pre-install snapshot inside userData/backups
        CreateDirectory "$APPDATA\${APP_PACKAGE_NAME}\backups\pre-install-$guardOldVersion"
        CopyFiles /SILENT "$APPDATA\${APP_PACKAGE_NAME}\config.json" "$APPDATA\${APP_PACKAGE_NAME}\backups\pre-install-$guardOldVersion"
      ${endif}

      ${if} ${FileExists} "$APPDATA\${APP_FILENAME}\config.json"
        CreateDirectory "$guardDataBackupDir\${APP_FILENAME}"
        CopyFiles /SILENT "$APPDATA\${APP_FILENAME}\*" "$guardDataBackupDir\${APP_FILENAME}"
      ${endif}

      # 2. Backup existing installed app directory before uninstallOldVersion touches it
      ${if} $guardOldInstDir != ""
      ${andIf} ${FileExists} "$guardOldInstDir\${APP_EXECUTABLE_FILENAME}"
        DetailPrint "Backing up previous ${PRODUCT_NAME} ($guardOldVersion) for safe rollback..."
        RMDir /r "$guardPrevAppDir.prev"
        ${if} ${FileExists} "$guardPrevAppDir\${APP_EXECUTABLE_FILENAME}"
          Rename "$guardPrevAppDir" "$guardPrevAppDir.prev"
        ${endif}
        CreateDirectory "$guardPrevAppDir"
        ClearErrors
        CopyFiles /SILENT "$guardOldInstDir\*" "$guardPrevAppDir"
        ${if} ${errors}
          ClearErrors
          ${if} ${FileExists} "$guardPrevAppDir.prev\${APP_EXECUTABLE_FILENAME}"
            RMDir /r "$guardPrevAppDir"
            Rename "$guardPrevAppDir.prev" "$guardPrevAppDir"
          ${endif}
        ${else}
          RMDir /r "$guardPrevAppDir.prev"
        ${endif}

        FileOpen $0 "$guardPendingFlag" w
        FileWrite $0 "previousVersion=$guardOldVersion$\r$\npreviousInstDir=$guardOldInstDir$\r$\n"
        FileClose $0
      ${endif}

      ${if} $installMode == "all"
        SetShellVarContext all
      ${endif}
    FunctionEnd

    Function GuardRollbackPreviousInstall
      ${if} $installMode == "all"
        SetShellVarContext current
      ${endif}

      ${if} $guardRoot == ""
        StrCpy $guardRoot "$LOCALAPPDATA\${APP_FILENAME}\install-guard"
        StrCpy $guardPrevAppDir "$guardRoot\previous-app"
        StrCpy $guardDataBackupDir "$guardRoot\data-backup"
        StrCpy $guardPendingFlag "$guardRoot\pending-install.flag"
      ${endif}

      ${if} $guardBackupDone == "1"
      ${andIf} ${FileExists} "$guardPendingFlag"
      ${andIf} ${FileExists} "$guardPrevAppDir\${APP_EXECUTABLE_FILENAME}"
      ${andIf} $guardOldInstDir != ""
        DetailPrint "Restoring previous ${PRODUCT_NAME} ($guardOldVersion)..."

        # Restore previous application files
        CreateDirectory "$guardOldInstDir"
        ClearErrors
        CopyFiles /SILENT "$guardPrevAppDir\*" "$guardOldInstDir"

        # Restore user data if missing or damaged
        ${if} ${FileExists} "$guardDataBackupDir\${APP_PACKAGE_NAME}\config.json"
          ${ifNot} ${FileExists} "$APPDATA\${APP_PACKAGE_NAME}\config.json"
            CreateDirectory "$APPDATA\${APP_PACKAGE_NAME}"
            CopyFiles /SILENT "$guardDataBackupDir\${APP_PACKAGE_NAME}\*" "$APPDATA\${APP_PACKAGE_NAME}"
          ${endif}
        ${endif}

        Delete "$guardPendingFlag"

        ${if} $installMode == "all"
          SetShellVarContext all
        ${endif}

        # Restore registry metadata for the rolled-back previous version
        WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation "$guardOldInstDir"
        WriteRegStr SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" ShortcutName "${SHORTCUT_NAME}"
        ${if} $installMode == "all"
          StrCpy $0 "/allusers"
        ${else}
          StrCpy $0 "/currentuser"
        ${endif}
        WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" DisplayName "${PRODUCT_NAME} $guardOldVersion"
        WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion" "$guardOldVersion"
        WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString '"$guardOldInstDir\${UNINSTALL_FILENAME}" $0'
        WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" QuietUninstallString '"$guardOldInstDir\${UNINSTALL_FILENAME}" $0 /S'

        MessageBox MB_OK|MB_ICONINFORMATION "${PRODUCT_NAME} ${VERSION} installation did not complete.$\r$\n$\r$\nYour previous version ($guardOldVersion) and all your notes/data have been safely restored."
      ${else}
        ${if} $installMode == "all"
          SetShellVarContext all
        ${endif}
      ${endif}
    FunctionEnd

    Function .onInstFailed
      Call GuardRollbackPreviousInstall
    FunctionEnd

    Function .onGUIEnd
      ${if} $guardInstallCompleted != "1"
        Call GuardRollbackPreviousInstall
      ${endif}
    FunctionEnd
  !endif
!macroend

!macro customInit
  !ifndef BUILD_UNINSTALLER
    StrCpy $guardBackupDone "0"
    StrCpy $guardInstallCompleted "0"
    ${If} ${UAC_IsInnerInstance}
      Call GuardBackupBeforeInstall
    ${EndIf}
  !endif
!macroend

!macro customCheckAppRunning
  !insertmacro _CHECK_APP_RUNNING
  !ifndef BUILD_UNINSTALLER
    Call GuardBackupBeforeInstall
  !endif
!macroend

!macro customUnInstallCheck
  ${if} ${errors}
  ${orIf} $R0 != 0
    DetailPrint "Previous uninstaller exited with status $R0; safely proceeding using backed-up fallback."
    ClearErrors
    !ifdef INSTALL_MODE_PER_ALL_USERS
      nsExec::Exec `taskkill /f /im "${APP_EXECUTABLE_FILENAME}"`
    !else
      nsExec::Exec `%SYSTEMROOT%\System32\cmd.exe /c taskkill /f /im "${APP_EXECUTABLE_FILENAME}" /fi "USERNAME eq %USERNAME%"`
    !endif
    Sleep 300
  ${endif}
!macroend

!macro customUnInstallCheckCurrentUser
  ${if} ${errors}
  ${orIf} $R0 != 0
    DetailPrint "Previous user uninstaller exited with status $R0; safely proceeding using backed-up fallback."
    ClearErrors
    nsExec::Exec `%SYSTEMROOT%\System32\cmd.exe /c taskkill /f /im "${APP_EXECUTABLE_FILENAME}" /fi "USERNAME eq %USERNAME%"`
    Sleep 300
  ${endif}
!macroend

!macro customInstall
  !ifndef BUILD_UNINSTALLER
    # Verify new executable actually landed before clearing rollback guard
    ${ifNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      Call GuardRollbackPreviousInstall
      Abort "Installation files could not be written to $INSTDIR. Rolled back to previous version."
    ${endif}

    ${if} $installMode == "all"
      SetShellVarContext current
    ${endif}

    # Ensure user data was never lost during upgrade/reinstall
    ${if} ${FileExists} "$guardDataBackupDir\${APP_PACKAGE_NAME}\config.json"
      ${ifNot} ${FileExists} "$APPDATA\${APP_PACKAGE_NAME}\config.json"
        CreateDirectory "$APPDATA\${APP_PACKAGE_NAME}"
        CopyFiles /SILENT "$guardDataBackupDir\${APP_PACKAGE_NAME}\*" "$APPDATA\${APP_PACKAGE_NAME}"
      ${endif}
    ${endif}

    Delete "$guardPendingFlag"

    System::Call 'kernel32::GetTickCount()i.r0'
    StrCpy $guardTickCount "$0"

    FileOpen $0 "$guardRoot\install-guard.meta" w
    FileWrite $0 "installId=${VERSION}-$guardTickCount$\r$\n"
    FileWrite $0 "previousVersion=$guardOldVersion$\r$\n"
    FileWrite $0 "newVersion=${VERSION}$\r$\n"
    FileWrite $0 "previousInstDir=$guardOldInstDir$\r$\n"
    FileWrite $0 "newInstDir=$INSTDIR$\r$\n"
    FileWrite $0 "rollbackDir=$guardPrevAppDir$\r$\n"
    FileWrite $0 "dataBackupDir=$guardDataBackupDir$\r$\n"
    FileClose $0

    ${if} $installMode == "all"
      SetShellVarContext all
    ${endif}

    StrCpy $guardInstallCompleted "1"
  !endif
!macroend
