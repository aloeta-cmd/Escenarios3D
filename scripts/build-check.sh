#!/bin/sh
# Compila con prioridad baja y falla de forma visible.
nice -n 10 node node_modules/vite/bin/vite.js build > shots/build.log 2>&1 || { grep -iE "error|fail" -A3 shots/build.log | head -20; exit 1; }
echo "build ok"
