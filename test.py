import re

with open('src/components/UserAccessManager.tsx', 'r') as f:
    content = f.read()

active_start = content.find('{/* Active Sessions Section */}')
active_end = content.find('<div className="bg-white p-8 rounded-[2.5rem] border border-neutral-100 shadow-sm space-y-8">')
print("active_start:", active_start)
print("active_end:", active_end)
