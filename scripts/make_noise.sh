#!/bin/bash

# A delightful noise maker script
# Uses macOS built-in afplay or falls back to say command

# Array of delightful system sounds on macOS
sounds=(
    "/System/Library/Sounds/Glass.aiff"
    "/System/Library/Sounds/Funk.aiff"
    "/System/Library/Sounds/Hero.aiff"
    "/System/Library/Sounds/Submarine.aiff"
    "/System/Library/Sounds/Blow.aiff"
)

# Pick a random sound
random_sound=${sounds[$RANDOM % ${#sounds[@]}]}

# Try to play the sound
if command -v afplay &> /dev/null; then
    afplay "$random_sound" 2>/dev/null || echo "🎵 Ding!"
elif command -v say &> /dev/null; then
    # Fallback to text-to-speech with a fun voice
    say -v Bells "ding dong" 2>/dev/null || echo "🎵 Ding!"
else
    # Last resort - just print something delightful
    echo "🎵 ✨ Delightful noise! ✨ 🎵"
fi
