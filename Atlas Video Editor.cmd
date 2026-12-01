@echo off
rem Abre o Atlas Video Editor. Na primeira vez, compila o projeto.
if not exist "%~dp0dist\desktop\main.cjs" (
  echo Compilando o Atlas Video Editor...
  pushd "%~dp0"
  call npm run build
  popd
)
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0dist\desktop\main.cjs" %*
