#!/bin/bash
cd /opt/cyagent
source python-embed/Scripts/activate 2>/dev/null || source venv/bin/activate
node main.js
