#!/bin/sh
# Runs the rules and browser tests side by side against one set of emulators.
vitest run tests/rules.test.ts & rules=$!
playwright test --reporter=line & e2e=$!
wait $rules; a=$?
wait $e2e; b=$?
[ $a -eq 0 ] && [ $b -eq 0 ]
