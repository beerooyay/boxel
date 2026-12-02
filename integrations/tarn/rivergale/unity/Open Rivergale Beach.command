#!/bin/zsh
set -eu
cd -- "${0:A:h}"
editor='/Applications/Unity/Hub/Editor/6000.3.27f1/Unity.app/Contents/MacOS/Unity'
exec "$editor" -projectPath "$PWD" -executeMethod BeachSetup.OpenBeach
