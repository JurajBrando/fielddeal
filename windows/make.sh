#!/bin/bash
# make.sh <package.tar.gz> <app folder> <version> <out.exe>: FieldDeal.exe and the setup program around the package
set -e
here="$(cd "$(dirname "$0")" && pwd)"; pkg="$(realpath "$1")"; app="$(realpath "$2")"; v="$3"; out="$(realpath -m "$4")"; tmp="$(mktemp -d)"
(cd "$here/.." && { [ -d node_modules/@resvg ] || npm i --no-save @resvg/resvg-js >/dev/null; } && node -e 'const {Resvg}=require("@resvg/resvg-js"),f=require("fs");f.writeFileSync(process.argv[2],new Resvg(f.readFileSync(process.argv[1],"utf8"),{fitTo:{mode:"width",value:512}}).render().asPng())' "$app/apps/web/public/favicon.svg" "$tmp/icon.png")
python3 "$here/art.py" "$tmp/icon.png" "$app/LICENSE" "$app/NOTICE" "$tmp/art" "$app/apps/api/assets/fonts/Figtree-Bold.ttf"
cd "$here"
d=(-V2 -INPUTCHARSET UTF8 "-DVERSION=$v" "-DART=$tmp/art" "-DMAKER=HeroFactory" "-DSOURCE=https://github.com/JurajBrando/fielddeal")
makensis "${d[@]}" "-DOUT=$tmp/FieldDeal.exe" app.nsi
makensis "${d[@]}" "-DOUT=$out" "-DAPP=$tmp/FieldDeal.exe" "-DPACKAGE=$pkg" setup.nsi
cp "$tmp/FieldDeal.exe" "$(dirname "$out")/FieldDeal-app.exe"
