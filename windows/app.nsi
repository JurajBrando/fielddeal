; FieldDeal.exe: starts FieldDeal and opens it in the browser. /stop, /backup and /restore do the rest of the Start menu.
!include common.nsh
!include nsDialogs.nsh
!include WinMessages.nsh
!include WordFunc.nsh
Name "${NAME}"
OutFile "${OUT}"
Icon "${ART}/fielddeal.ico"
SilentInstall silent
AutoCloseWindow true
ShowInstDetails nevershow
VIProductVersion "${VERSION}.0"
VIAddVersionKey ProductName "${NAME}"
VIAddVersionKey FileDescription "${NAME}"
VIAddVersionKey CompanyName "${MAKER}"
VIAddVersionKey LegalCopyright "GNU AGPL-3.0 and others: see LICENSE.txt"
VIAddVersionKey FileVersion "${VERSION}"
VIAddVersionKey ProductVersion "${VERSION}"
!insertmacro Common ""
Var MODE
Var FILE
Var LAST
Var WAITED
Var QUIET ; 1 with /quiet: no questions and no browser, for tests and scripts

!macro Show TEXT
  Banner::getWindow
  Pop $9
  ${If} $9 != 0
    GetDlgItem $8 $9 1030
    SendMessage $8 ${WM_SETTEXT} 0 "STR:${TEXT}"
  ${EndIf}
!macroend
!define Show "!insertmacro Show"

Function Problem
  Banner::destroy
  CreateDirectory "$LOCALAPPDATA\${NAME}"
  nsExec::Exec '"$SYS\cmd.exe" /c ""${WSL64}" -d ${DISTRO} -u root -- sh -c "tail -n 40 /opt/fielddeal/log/*.log; df -h /; free -m" > "$LOCALAPPDATA\${NAME}\problem.txt" 2>&1"'
  Pop $0
  ${If} $QUIET != 1
  ${AndIf} ${Cmd} `MessageBox MB_ICONEXCLAMATION|MB_YESNO "$1$\r$\n$\r$\nRestarting the computer often helps. Do you want to see the details now?" IDYES`
    ExecShell open "notepad.exe" '"$LOCALAPPDATA\${NAME}\problem.txt"'
  ${EndIf}
  SetErrorLevel 1
  Quit
FunctionEnd

Function Start
  ; Runs on by itself, without a window, until it's stopped.
  System::Alloc 72
  Pop $3
  System::Call '*$3(i 68)'
  System::Alloc 16
  Pop $4
  System::Call `kernel32::CreateProcess(t "$WSL", t '"$WSL" -d ${DISTRO} -u root -- /opt/fielddeal/start.sh', p 0, p 0, i 0, i 0x08000000, p 0, p 0, p $3, p $4) i .r5`
  System::Free $3
  System::Free $4
  ${If} $5 == 0
    StrCpy $1 "Windows couldn't start FieldDeal."
    Call Problem
  ${EndIf}
FunctionEnd

Section
  Call FindSystem
  ${GetParameters} $MODE
  ${GetOptions} $MODE "/quiet" $0
  ${IfNot} ${Errors}
    StrCpy $QUIET 1
    ${WordReplace} $MODE " /quiet" "" "+" $MODE
  ${EndIf}
  ${GetOptions} $MODE "/restore=" $FILE
  ${If} ${FileExists} "$FILE"
    StrCpy $MODE "/restore"
  ${EndIf}
  System::Call 'kernel32::CreateMutex(p 0, i 0, t "FieldDealApp") p .r1 ?e'
  Pop $0
  ${If} $0 == 183
    Quit ; the first one is still at it
  ${EndIf}
  nsExec::ExecToStack '"$WSL" -d ${DISTRO} -u root -- /opt/fielddeal/status.sh'
  Pop $0
  Pop $1
  ${If} $0 != 0
    StrCpy $1 "FieldDeal's files weren't found on this computer, or Windows couldn't open them. If it was removed, install it again."
    Call Problem
  ${EndIf}

  ${Select} $MODE
  ${Case} "/stop"
    Banner::show /NOUNLOAD "Stopping FieldDeal..."
    ${Inside} stop.sh
    nsExec::Exec '"$WSL" --terminate ${DISTRO}'
    Pop $0
    Banner::destroy
    ${If} $QUIET != 1
      MessageBox MB_ICONINFORMATION "FieldDeal has stopped. Your data is safe. Start it again from the desktop icon."
    ${EndIf}

  ${Case} "/backup"
    ${If} $QUIET != 1
    ${AndIf} ${Cmd} `MessageBox MB_ICONQUESTION|MB_OKCANCEL "FieldDeal stops for a moment while the backup is made, then starts again. Save your work first.$\r$\n$\r$\nThe backup holds everything: customers, invoices, files and passwords. Keep it somewhere safe, best on another disk." IDCANCEL`
      Quit
    ${EndIf}
    CreateDirectory "$DOCUMENTS\FieldDeal Backups"
    ${GetTime} "" "L" $0 $1 $2 $3 $4 $5 $6
    StrCpy $FILE "$DOCUMENTS\FieldDeal Backups\FieldDeal $2-$1-$0 $4-$5-$6.fdbackup"
    Banner::show /NOUNLOAD "Making the backup..."
    nsExec::Exec '"$SYS\cmd.exe" /c ""${WSL64}" -d ${DISTRO} -u root -- /opt/fielddeal/backup.sh > "$FILE.part""'
    Pop $0
    ${If} $0 != 0
      Delete "$FILE.part"
      StrCpy $1 "The backup couldn't be made. Is there enough room on the disk?"
      Call Problem
    ${EndIf}
    Rename "$FILE.part" "$FILE"
    Banner::destroy
    Call Open
    ${If} $QUIET != 1
      MessageBox MB_ICONINFORMATION "The backup is in:$\r$\n$FILE"
    ${EndIf}

  ${Case} "/restore"
    ${IfNot} ${FileExists} "$FILE"
      InitPluginsDir
      nsDialogs::SelectFileDialog open "$DOCUMENTS\FieldDeal Backups\" "FieldDeal backups|*.fdbackup"
      Pop $FILE
      ${If} $FILE == ""
        Quit
      ${EndIf}
    ${EndIf}
    ${If} $QUIET != 1
    ${AndIf} ${Cmd} `MessageBox MB_ICONEXCLAMATION|MB_OKCANCEL|MB_DEFBUTTON2 "Everything in FieldDeal now is replaced by what's in this backup:$\r$\n$FILE$\r$\n$\r$\nAnything entered since then is lost. Go on?" IDCANCEL`
      Quit
    ${EndIf}
    Banner::show /NOUNLOAD "Putting the backup back..."
    nsExec::ExecToStack '"$SYS\cmd.exe" /c ""${WSL64}" -d ${DISTRO} -u root -- /opt/fielddeal/restore.sh < "$FILE""'
    Pop $0
    Pop $1
    ${If} $0 != 0
      Banner::destroy
      StrCpy $2 $1 5
      ${If} $2 == "NEWER"
        ${If} $QUIET != 1
          MessageBox MB_ICONEXCLAMATION "This backup was made by a newer FieldDeal. Install that version first, then try again. Nothing was changed."
        ${EndIf}
      ${Else}
        ${If} $QUIET != 1
          MessageBox MB_ICONEXCLAMATION "This file isn't a complete FieldDeal backup. Nothing was changed."
        ${EndIf}
      ${EndIf}
      Call Open
      SetErrorLevel 1
      Quit
    ${EndIf}
    Banner::destroy
    Call Open

  ${CaseElse}
    Call Open
  ${EndSelect}
SectionEnd

; Starts it unless it runs, waits until it answers, and opens the browser.
Function Open
  ${Inside} status.sh
  StrCpy $2 $1 5
  ${If} $2 != "READY"
    Banner::show /NOUNLOAD "Starting FieldDeal..."
    Call Start
    StrCpy $WAITED 0
    StrCpy $LAST ""
    ${Do}
      Sleep 1500
      IntOp $WAITED $WAITED + 1
      ${Inside} status.sh
      StrCpy $2 $1 5
      ${If} $2 == "READY"
        ${ExitDo}
      ${EndIf}
      StrCpy $2 $1 6
      ${If} $2 == "FAILED"
        StrCpy $1 $1 "" 7
        Call Problem
      ${EndIf}
      ${If} $WAITED > 400
        StrCpy $1 "FieldDeal is taking too long to start."
        Call Problem
      ${EndIf}
      ${If} $1 != $LAST
      ${AndIf} $1 != ""
      ${AndIf} $2 != "STOPPE"
        StrCpy $LAST $1
        ${Show} "$1"
      ${EndIf}
    ${Loop}
    Banner::destroy
  ${EndIf}
  ${If} $QUIET != 1
    ExecShell open "${SITE}"
  ${EndIf}
FunctionEnd
