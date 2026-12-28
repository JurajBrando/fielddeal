; FieldDeal-Setup.exe: turns on the part of Windows it needs, puts FieldDeal in, and updates one that's here without touching its data.
!include common.nsh
!include MUI2.nsh
!include WinVer.nsh
!include Sections.nsh
Name "${NAME}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\FieldDeal"
InstallDirRegKey HKCU "${KEY}" "Folder"
BrandingText "FieldDeal ${VERSION}"
ShowInstDetails nevershow
ShowUninstDetails nevershow
SetCompressor lzma
VIProductVersion "${VERSION}.0"
VIAddVersionKey ProductName "${NAME}"
VIAddVersionKey FileDescription "${NAME} Setup"
VIAddVersionKey CompanyName "${MAKER}"
VIAddVersionKey LegalCopyright "GNU AGPL-3.0 and others: see LICENSE.txt"
VIAddVersionKey FileVersion "${VERSION}"
VIAddVersionKey ProductVersion "${VERSION}"

!define MUI_ICON "${ART}/fielddeal.ico"
!define MUI_UNICON "${ART}/fielddeal.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "${ART}/side.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "${ART}/side.bmp"
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "${ART}/head.bmp"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Welcome to FieldDeal"
!define MUI_WELCOMEPAGE_TEXT "Quotes, jobs, invoices, accounting and finding customers, in one program on your own computer. Your data stays here.$\r$\n$\r$\nIt needs Windows 10 or 11 (64-bit), 8 GB of memory (16 GB is better) and about 10 GB of free disk space.$\r$\n$\r$\nFieldDeal runs in a part of Windows called WSL. If it isn't turned on yet, Setup turns it on: Windows asks for your permission, and the computer has to restart once.$\r$\n$\r$\nClick Next to go on."
!insertmacro MUI_PAGE_WELCOME
!define MUI_LICENSEPAGE_TEXT_BOTTOM "FieldDeal is free software. If you accept, click I Agree."
!insertmacro MUI_PAGE_LICENSE "${ART}/LICENSE.txt"
!define MUI_PAGE_CUSTOMFUNCTION_PRE SkipIfHere
!define MUI_DIRECTORYPAGE_TEXT_TOP "FieldDeal and all your data go into this folder. About 10 GB of free space is needed."
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TEXT_LARGE
!define MUI_FINISHPAGE_TITLE "FieldDeal is ready"
!define MUI_FINISHPAGE_TEXT "Open it any time from the FieldDeal icon on your desktop. It opens in your web browser.$\r$\n$\r$\nThe first person to sign up is the owner. Keep the spare key file it gives you: it gets you back in if you forget your password.$\r$\n$\r$\nMake a backup now and then: Start menu, FieldDeal, Back up FieldDeal."
!define MUI_FINISHPAGE_RUN "$INSTDIR\FieldDeal.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open FieldDeal now"
!define MUI_FINISHPAGE_NOREBOOTSUPPORT
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro Common ""
!insertmacro Common "un."
Var HERE     ; 1 when a FieldDeal with its data is on this computer
Var RESUMED  ; 1 after the restart that WSL needs
Var LOG

Function SkipIfHere
  ${If} $HERE == 1
    Abort
  ${EndIf}
FunctionEnd

Function .onInit
  Call FindSystem
  System::Call 'kernel32::CreateMutex(p 0, i 0, t "FieldDealSetup") p .r1 ?e'
  Pop $0
  ${If} $0 == 183
    Abort
  ${EndIf}
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "FieldDeal needs a 64-bit Windows 10 or 11." /SD IDOK
    Abort
  ${EndIf}
  ${If} ${IsNativeARM64}
    MessageBox MB_ICONSTOP "FieldDeal doesn't run on Windows computers with an ARM processor (such as Snapdragon) yet." /SD IDOK
    Abort
  ${EndIf}
  ${If} ${AtMostWin8.1}
    MessageBox MB_ICONSTOP "FieldDeal needs Windows 10 or 11." /SD IDOK
    Abort
  ${EndIf}
  ${IfNot} ${FileExists} "$WSL"
    MessageBox MB_ICONSTOP "This Windows is too old for FieldDeal. Install the latest Windows updates, then try again." /SD IDOK
    Abort
  ${EndIf}
!ifdef PARTS
  ${IfNot} ${FileExists} "$EXEDIR\${PARTS}-part1.bin"
  ${OrIfNot} ${FileExists} "$EXEDIR\${PARTS}-part2.bin"
  ${OrIfNot} ${FileExists} "$EXEDIR\${PARTS}-part3.bin"
    MessageBox MB_ICONSTOP "Put these three files in the same folder as this program, then open it again:$\r$\n$\r$\n${PARTS}-part1.bin$\r$\n${PARTS}-part2.bin$\r$\n${PARTS}-part3.bin" /SD IDOK
    Abort
  ${EndIf}
!endif
  ClearErrors
  ${GetOptions} $CMDLINE "/resume" $0
  ${IfNot} ${Errors}
    StrCpy $RESUMED 1
  ${EndIf}
  Call HasWSL
  ${If} $0 == 1
    ${Inside} status.sh
    ${If} $0 == 0
      StrCpy $HERE 1
    ${EndIf}
  ${EndIf}
  ; Less memory than it runs in: say so, and let them decide.
  System::Call '*(i 64, i, l, l, l, l, l, l, l) p .r1'
  System::Call 'kernel32::GlobalMemoryStatusEx(p r1)'
  System::Call '*$1(i, i, l .r2)'
  System::Free $1
  System::Int64Op $2 / 1048576
  Pop $2
  ${If} $2 < 7000
  ${AndIf} $HERE != 1
    MessageBox MB_ICONEXCLAMATION|MB_YESNO "This computer has less than 8 GB of memory, so FieldDeal may be slow or not start. Install it anyway?" /SD IDYES IDYES +2
    Abort
  ${EndIf}
FunctionEnd

; Is WSL here at all? $0: 1 or 0. Asking wsl.exe itself can wait for a key press on a computer without it.
Function HasWSL
  StrCpy $0 0
  ${If} ${FileExists} "$PROGRAMFILES64\WSL\wsl.exe"
    StrCpy $0 1
  ${EndIf}
  SetRegView 64
  ReadRegStr $1 HKLM "SYSTEM\CurrentControlSet\Services\LxssManager" "ImagePath"
  SetRegView 32
  ${If} $1 != ""
    StrCpy $0 1
  ${EndIf}
FunctionEnd

; Turns WSL on, with the administrator's permission, and goes on after the restart.
Function TurnOnWSL
  DetailPrint "Turning on the part of Windows FieldDeal needs..."
  MessageBox MB_ICONINFORMATION|MB_OKCANCEL "FieldDeal needs a part of Windows called WSL, which isn't turned on yet.$\r$\n$\r$\nClick OK, then Yes when Windows asks for permission. After that the computer has to restart, and Setup goes on by itself when you sign in again." /SD IDOK IDOK +2
  Abort "Setup was stopped."
  InitPluginsDir
  File "/oname=$PLUGINSDIR\turn-on-wsl.cmd" "turn-on-wsl.cmd"
  ClearErrors
  ExecShellWait "runas" "$SYS\cmd.exe" '/c "$PLUGINSDIR\turn-on-wsl.cmd"' SW_SHOWNORMAL
  ${If} ${Errors}
    MessageBox MB_ICONEXCLAMATION "Windows wasn't given permission, so WSL is still off. Run Setup again when someone with the administrator's password is there." /SD IDOK
    Abort "WSL wasn't turned on."
  ${EndIf}
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\RunOnce" "FieldDealSetup" '"$EXEPATH" /resume'
  MessageBox MB_ICONQUESTION|MB_YESNO "The computer has to restart now. Save your work in other programs first.$\r$\n$\r$\nSetup opens again after you sign in. Please leave this file where it is until then.$\r$\n$\r$\nRestart now?" /SD IDNO IDNO +2
  Reboot
  Abort "Restart the computer to go on. Setup opens again by itself."
FunctionEnd

; $1: what wsl.exe said. Kept in a file for whoever helps.
Function NoteProblem
  StrCpy $LOG "$LOCALAPPDATA\FieldDeal-setup.txt"
  FileOpen $9 $LOG w
  FileWriteUTF16LE /BOM $9 "FieldDeal ${VERSION} Setup$\r$\n$1$\r$\n"
  FileClose $9
FunctionEnd

Section "FieldDeal" Main
  AddSize 4500000
  SetOutPath "$INSTDIR"
  ${If} $HERE != 1
    Call HasWSL
    ${If} $0 == 0
      Call TurnOnWSL
    ${EndIf}
    ${GetRoot} "$INSTDIR" $1
    ${DriveSpace} "$1\" "/D=F /S=M" $2
    ${If} $2 < 6000
      MessageBox MB_ICONEXCLAMATION "There isn't enough room on $1 FieldDeal needs about 10 GB free, and there are $2 MB." /SD IDOK
      Abort "Not enough disk space."
    ${EndIf}
  ${EndIf}

  DetailPrint "Copying FieldDeal (about a minute)..."
  SetDetailsPrint textonly
  File "/oname=FieldDeal.exe" "${APP}"
  File "/oname=LICENSE.txt" "${ART}/LICENSE.txt"
  File "/oname=NOTICE.txt" "${ART}/NOTICE.txt"
!ifdef PARTS
  nsExec::Exec '"$SYS\cmd.exe" /c copy /b /y "$EXEDIR\${PARTS}-part1.bin"+"$EXEDIR\${PARTS}-part2.bin"+"$EXEDIR\${PARTS}-part3.bin" "$INSTDIR\fielddeal.tar.gz"'
  Pop $0
  Push $R0
  FileOpen $9 "$INSTDIR\fielddeal.tar.gz" r
  FileSeek $9 0 END $R0
  FileClose $9
  StrCpy $1 $R0
  Pop $R0
  ${If} $0 != 0
  ${OrIf} $1 != ${BYTES}
    Delete "$INSTDIR\fielddeal.tar.gz"
    MessageBox MB_ICONSTOP "One of FieldDeal's data files is damaged or incomplete, or the disk is full. Download the three part files again and keep them beside this program." /SD IDOK
    Abort "The data files aren't complete."
  ${EndIf}
!else
  SetCompress off
  File "/oname=fielddeal.tar.gz" "${PACKAGE}"
  SetCompress auto
!endif

  ${If} $HERE == 1
    DetailPrint "Making a backup before the update..."
    CreateDirectory "$DOCUMENTS\FieldDeal Backups"
    ReadRegStr $3 HKCU "${KEY}" "Installed"
    nsExec::Exec '"$SYS\cmd.exe" /c ""${WSL64}" -d ${DISTRO} -u root -- /opt/fielddeal/backup.sh > "$DOCUMENTS\FieldDeal Backups\Before the update from $3.fdbackup""'
    Pop $0
    ${If} $0 != 0
      Delete "$DOCUMENTS\FieldDeal Backups\Before the update from $3.fdbackup"
      MessageBox MB_ICONEXCLAMATION|MB_YESNO|MB_DEFBUTTON2 "A backup before the update couldn't be made (it's normal if FieldDeal was never opened). Update anyway?" /SD IDYES IDYES +3
      Delete "$INSTDIR\fielddeal.tar.gz"
      Abort "Nothing was changed."
    ${EndIf}
    DetailPrint "Updating FieldDeal. Your data stays as it is..."
    nsExec::ExecToStack '"$SYS\cmd.exe" /c ""${WSL64}" -d ${DISTRO} -u root -- /opt/fielddeal/update.sh < "$INSTDIR\fielddeal.tar.gz""'
    Pop $0
    Pop $1
    Delete "$INSTDIR\fielddeal.tar.gz"
    ${If} $0 != 0
      Call NoteProblem
      MessageBox MB_ICONSTOP "The update couldn't be put in. FieldDeal is as it was before.$\r$\n$\r$\nDetails: $LOG" /SD IDOK
      Abort "The update couldn't be put in."
    ${EndIf}
  ${Else}
    DetailPrint "Setting FieldDeal up (a few minutes)..."
    CreateDirectory "$INSTDIR\system"
    nsExec::ExecToStack '"$WSL" --import ${DISTRO} "$INSTDIR\system" "$INSTDIR\fielddeal.tar.gz" --version 2'
    Pop $0
    Pop $1
    ${If} $0 == 0
      ${Inside} status.sh ; it has to run too, not only be there
      ${If} $0 != 0
        StrCpy $2 $1
        nsExec::Exec '"$WSL" --unregister ${DISTRO}'
        Pop $3
        StrCpy $1 $2
      ${EndIf}
    ${EndIf}
    ${If} $0 != 0
      Delete "$INSTDIR\fielddeal.tar.gz"
      Call NoteProblem
      ${If} $RESUMED != 1
        Call TurnOnWSL
      ${EndIf}
      MessageBox MB_ICONSTOP "Windows couldn't start FieldDeal's system, even after the restart.$\r$\n$\r$\nMost often virtualization is turned off in the computer's BIOS/UEFI settings (Intel VT-x or AMD SVM), or a company policy blocks WSL.$\r$\n$\r$\nDetails: $LOG" /SD IDOK
      Abort "FieldDeal couldn't be set up."
    ${EndIf}
    Delete "$INSTDIR\fielddeal.tar.gz"
  ${EndIf}

  WriteRegStr HKCU "${KEY}" "Folder" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "Installed" "${VERSION}"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\FieldDeal.lnk" "$INSTDIR\FieldDeal.exe"
  CreateDirectory "$SMPROGRAMS\FieldDeal"
  CreateShortcut "$SMPROGRAMS\FieldDeal\FieldDeal.lnk" "$INSTDIR\FieldDeal.exe"
  CreateShortcut "$SMPROGRAMS\FieldDeal\Stop FieldDeal.lnk" "$INSTDIR\FieldDeal.exe" "/stop"
  CreateShortcut "$SMPROGRAMS\FieldDeal\Back up FieldDeal.lnk" "$INSTDIR\FieldDeal.exe" "/backup"
  CreateShortcut "$SMPROGRAMS\FieldDeal\Restore a backup.lnk" "$INSTDIR\FieldDeal.exe" "/restore"
  CreateShortcut "$SMPROGRAMS\FieldDeal\Uninstall FieldDeal.lnk" "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "FieldDeal"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "${MAKER}"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\FieldDeal.exe"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNKEY}" "URLInfoAbout" "${SOURCE}"
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" 3800000
SectionEnd

Function un.onInit
  Call un.FindSystem
  MessageBox MB_ICONEXCLAMATION|MB_YESNO|MB_DEFBUTTON2 "Uninstalling deletes FieldDeal and EVERYTHING in it: customers, invoices, files. This can't be undone.$\r$\n$\r$\nBackups in Documents\FieldDeal Backups stay. If you want one, click No and choose Back up FieldDeal in the Start menu first.$\r$\n$\r$\nDelete everything?" /SD IDYES IDYES +2
  Abort
FunctionEnd

Section "Uninstall"
  DetailPrint "Removing FieldDeal..."
  ${Inside} stop.sh
  nsExec::ExecToStack '"$WSL" --unregister ${DISTRO}'
  Pop $0
  Pop $1
  Delete "$INSTDIR\FieldDeal.exe"
  Delete "$INSTDIR\LICENSE.txt"
  Delete "$INSTDIR\NOTICE.txt"
  Delete "$INSTDIR\fielddeal.tar.gz"
  Delete "$INSTDIR\Uninstall.exe"
  Delete "$INSTDIR\system\ext4.vhdx"
  RMDir "$INSTDIR\system"
  RMDir "$INSTDIR"
  Delete "$DESKTOP\FieldDeal.lnk"
  Delete "$SMPROGRAMS\FieldDeal\*.lnk"
  RMDir "$SMPROGRAMS\FieldDeal"
  DeleteRegKey HKCU "${KEY}"
  DeleteRegKey HKCU "${UNKEY}"
SectionEnd
