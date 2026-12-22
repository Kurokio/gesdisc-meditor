#!/bin/bash

# Get the absolute path of the directory containing this script
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Define the file path to check for
FILE="$SCRIPT_DIR/API_Submissions.txt"

# Load the private SSH key path from the .env file in the xmlConverter directory
ENV_FILE="$SCRIPT_DIR/.env"
set -a
source "$ENV_FILE"
set +a

# ensure file strict permissions for private SSH key
chmod 600 "$BOT_SSH_KEY_PATH"

# -f checks if the file exists AND is a regular file
if [ -f "$FILE" ]; then
    echo "Records submitted via API are queued! Running command to push to Github."
    # push all to Github
    "/opt/venv/bin/python" publishToGithub.py $FILE
fi

# if no errors, remove the file to prevent duplicate submissions (need to test)
if [ $? -eq 0 ]; then
    echo "Successfully pushed to Github. Removing $FILE to prevent duplicate submissions."
    rm "$FILE"
else
    echo "Error occurred while pushing to Github. $FILE will not be removed to allow for retry."
fi