# 노트북 작업 스케줄러용. 읽을 것이 없으면 AI 를 부르지 않고 끝난다 (토큰 0).
param([Parameter(Mandatory)] [string] $Repo)  # chaenggimi-web 을 받아 둔 폴더. 이 일에만 쓰는 폴더여야 한다
$ErrorActionPreference = 'Stop'
# 한글을 그대로 주고받는다. 이 파일도 BOM 이 있어야 Windows PowerShell 5.1 이 한글을 읽는다.
$OutputEncoding = [Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
function Must([string] $what) { if ($LASTEXITCODE -ne 0) { throw "$what 실패 ($LASTEXITCODE)" } }
# PDF 원문을 읽는 pdftotext 는 Git for Windows 에 들어 있다
$env:PATH += [IO.Path]::PathSeparator + 'C:\Program Files\Git\mingw64\bin'
Set-Location $Repo
git fetch -q origin main; Must 'git fetch'
git reset -q --hard origin/main; Must 'git reset'
$work = Join-Path ([IO.Path]::GetTempPath()) ('bans-' + [guid]::NewGuid().ToString('N'))
node bans/prepare.mjs $work
if ($LASTEXITCODE -eq 10) { exit 0 }
Must 'prepare'
try {
  # AI 에게는 그 폴더의 파일을 읽고 고치는 것만 준다. 명령·인터넷·커넥터·내 설정은 안 준다.
  Push-Location $work
  try {
    'AI.md 를 읽고 그대로 해 주세요.' | claude -p --restricted --strict-mcp-config --tools 'Read,Edit' --permission-mode acceptEdits --model sonnet --no-session-persistence
    Must 'claude'  # 한도·로그인 문제로 못 읽었으면 아무것도 안 남기고 다음 차례에 다시 읽는다
  } finally { Pop-Location }
  # 고친 것은 여기서 원문을 다시 받아 대조한다. 막히면 옛 문구가 그대로 남고 이슈도 열린 채다.
  node bans/apply.mjs (Join-Path $work 'next.json') bans.json bans/state.json
  if ($LASTEXITCODE -ne 0) { Write-Output '고칠 것이 없거나 막혔다. 옛 문구를 그대로 둔다.' }
  git add bans.json bans/state.json
  git diff --cached --quiet
  if ($LASTEXITCODE -ne 0) {
    git commit -qm '금지 물품: 바뀐 원문 읽기'; Must 'git commit'
    git push -q origin HEAD:main; Must 'git push'
  }
} finally { Remove-Item -Recurse -Force -LiteralPath $work -ErrorAction SilentlyContinue }
