; Shared by the installer and FieldDeal.exe.
Unicode true
ManifestDPIAware true
ManifestSupportedOS all
RequestExecutionLevel user
!include LogicLib.nsh
!include x64.nsh
!include FileFunc.nsh
!include StrFunc.nsh
!define NAME "FieldDeal"
!define DISTRO "FieldDeal"
!define KEY "Software\FieldDeal"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\FieldDeal"
!define SITE "http://localhost:28080"
Var SYS   ; the 64-bit system folder, as this 32-bit program sees it
Var WSL
; For a command line that the 64-bit cmd.exe reads: to it, wsl.exe is where Windows says it is.
!define WSL64 "$WINDIR\System32\wsl.exe"

!macro Common un
Function ${un}FindSystem
  StrCpy $SYS "$WINDIR\System32"
  ${If} ${RunningX64}
  ${AndIf} ${FileExists} "$WINDIR\Sysnative\cmd.exe"
    StrCpy $SYS "$WINDIR\Sysnative"
  ${EndIf}
  StrCpy $WSL "$SYS\wsl.exe"
  System::Call 'kernel32::SetEnvironmentVariable(t "WSL_UTF8", t "1")'
FunctionEnd
!macroend
; Runs one of FieldDeal's scripts out of sight. $0: how it ended, $1: what it said.
!macro Inside SCRIPT
  nsExec::ExecToStack '"$WSL" -d ${DISTRO} -u root -- /opt/fielddeal/${SCRIPT}'
  Pop $0
  Pop $1
!macroend
!define Inside "!insertmacro Inside"
