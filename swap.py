import re

with open('src/components/UserAccessManager.tsx', 'r') as f:
    content = f.read()

active_start = content.find('{/* Active Sessions Section */}')
active_end = content.find('<div className="bg-white p-8 rounded-[2.5rem] border border-neutral-100 shadow-sm space-y-8">', active_start)

if active_start != -1 and active_end != -1:
    active_section = content[active_start:active_end]
    
    user_access_start = active_end
    user_access_end = content.find('</div>\n      {/* Individual Access Modal */}', user_access_start) + len('</div>\n')
    
    if user_access_end != -1:
        user_access_section = content[user_access_start:user_access_end]
        
        # We need to swap them inside the main div container.
        # Main div is `<div className="space-y-8">`
        # Swap: user_access_section then active_section
        
        new_content = content[:active_start] + user_access_section + active_section + content[user_access_end:]
        
        with open('src/components/UserAccessManager.tsx', 'w') as f:
            f.write(new_content)
        print("Swap successful")
    else:
        print("Could not find end of User Access section")
else:
    print("Could not find active section")
