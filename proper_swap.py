import re

with open('src/components/UserAccessManager.tsx', 'r') as f:
    content = f.read()

active_start = content.find('{/* Active Sessions Section */}')
user_access_start = content.find('<div className="bg-white p-8 rounded-[2.5rem] border border-neutral-100 shadow-sm space-y-8">', active_start)

# find the start of individual access modal
modal_start = content.find('{/* Individual Access Modal */}', user_access_start)

if active_start != -1 and user_access_start != -1 and modal_start != -1:
    # We want to swap active_section and user_access_section
    # The active_section is from active_start to user_access_start
    active_section = content[active_start:user_access_start]
    
    # user_access_section is from user_access_start to right before modal_start (including the closing div)
    # wait, there's `</div>\n      {/* Individual Access Modal */}`
    # Let's just find the last </div> before modal_start
    idx = content.rfind('</div>', user_access_start, modal_start)
    if idx != -1:
        user_access_end = idx + len('</div>') + 1 # +1 for newline or just idx + 6
        user_access_section = content[user_access_start:user_access_end]
        
        # We need to prepend active_start with `{/* User Access Section */}\n` for clarity maybe?
        
        new_content = content[:active_start] + user_access_section + "\n      " + active_section + content[user_access_end:]
        with open('src/components/UserAccessManager.tsx', 'w') as f:
            f.write(new_content)
        print("Swap successful")
    else:
        print("Could not find closing div")
else:
    print("Failed to find boundaries")
