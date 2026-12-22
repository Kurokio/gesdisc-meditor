#!/usr/bin/env python3

import argparse, os, shutil
import subprocess
from pathlib import Path
from datetime import datetime
from dotenv import load_dotenv


def main() -> None:
	"Copy a file to the local testing repository and stage it."
	parser = argparse.ArgumentParser(
		description="Copy a file to the local testing repository and stage it."
	)
	parser.add_argument("file", type=Path, help="Path to the file to publish or to list of files to publish")
	parser.add_argument(
		"--testing-dir",
		type=Path,
		default=Path("testing"),
		help="Path to the local testing repository (default: testing)",
	)
	args = parser.parse_args()

	source = args.file.resolve()
	# if list of files to publish is passed
	if str(source).endswith(".txt"):
		with open(str(source), 'r', encoding='utf-8') as file:
			publishList = file.read().splitlines()
	# a single file is passed
	else:
		publishList = [str(source)]
	for submission in publishList:
		# format correct file path
		*_, formattedSource = submission.partition("convertedXMLs/")
		testing_dir = args.testing_dir.resolve()
		destination = testing_dir / Path(formattedSource).parent

		if not (testing_dir / ".git").exists():
			parser.error(f"not a git repository: {testing_dir}")

		# if record was deleted, delete file and as many empty parent directories as needed
		if submission.startswith("delete:"):
			file_path = testing_dir / Path(formattedSource)
			# Safely delete the file (ignores error if file doesn't exist)
			file_path.unlink(missing_ok=True)
			try:
				os.removedirs(destination)
				print("Successfully removed empty parent directories.")
			except OSError as e:
				# This will catch errors if the initial leaf directory wasn't empty,
				# or if permissions issues prevent deletion.
				print(f"Directory cleanup stopped: {e}")
		else:
			# otherwise, create any missing directories
			destination.mkdir(parents=True, exist_ok=True)
			# copy over new file to testing dir
			shutil.copy2(submission, (testing_dir / formattedSource))

	# get datetime for commit msg
	timestamp = datetime.now().replace(microsecond=0)
	commitMessage = f"mEditor push {timestamp}"

	# Load variables from the .env file
	load_dotenv()

	BOT_NAME = os.getenv("BOT_NAME", "mEditor-Bot")
	BOT_EMAIL = os.getenv("BOT_EMAIL", "bot@example.com")
	SSH_KEY_PATH = os.getenv("BOT_SSH_KEY_PATH")

	if not SSH_KEY_PATH:
		raise ValueError("Error: BOT_SSH_KEY_PATH is missing from the environment configuration.")

	def fix_git_ownership():
		"""Adds the repository path to Git's safe.directory list inside the container."""
		#repo_path = "/usr/src/app/packages/xmlConverter/testing"
		
		# Run the fix command recommended by the Git error
		cmd = ["git", "config", "--global", "--add", "safe.directory", testing_dir]
		
		result = subprocess.run(cmd, capture_output=True, text=True)
		if result.returncode != 0:
			print(f"Warning: Could not set safe.directory. Error: {result.stderr}")
		else:
			print(f"Successfully added {testing_dir} to Git safe directories.")

	def run_git_cmd(cmd_list, custom_env=None):
		"""Executes git commands via subprocess and safely isolates errors."""
		result = subprocess.run(cmd_list, capture_output=True, text=True, env=custom_env)
		if result.returncode != 0:
			raise RuntimeError(f"Command {' '.join(cmd_list)} failed.\nError: {result.stderr.strip()}")
		return result.stdout

	def automate_git_push():
		# Force Git to swap HTTPS URLs to SSH URLs for GitHub
		# This automatically converts 'https://github.com' to 'git@github.com:' behind the scenes
		run_git_cmd([
			"git", "-C", testing_dir, "config", "--local", 
			"url.git@github.com:.insteadOf", "https://github.com"
		])
		# Prepare environment with the custom SSH Key targeting Git
		# StrictHostKeyChecking=no prevents the script from freezing on an interactive prompt on EC2
		env_config = os.environ.copy()
		env_config["GIT_SSH_COMMAND"] = f"ssh -i {SSH_KEY_PATH} -o StrictHostKeyChecking=no"

		# Check if there are any changes to commit
		# 'git status --porcelain' returns an empty string if the working directory is clean
		status_output = run_git_cmd(["git", "-C", str(testing_dir), "status", "--porcelain"])
		if not status_output.strip():
			print("No changes detected. Skipping automated push.")
			return

		# Setup local identity context for this execution
		run_git_cmd(["git", "-C", str(testing_dir), "config", "user.name", BOT_NAME])
		run_git_cmd(["git", "-C", str(testing_dir), "config", "user.email", BOT_EMAIL])

		# Pull the latest changes to avoid conflicts
		print(f"git -C {str(testing_dir)} pull")
		run_git_cmd(["git", "-C", str(testing_dir), "pull"], custom_env=env_config)

		# Stage and commit changes with a clean timestamp
		commit_time = datetime.now().replace(microsecond=0).strftime("%Y-%m-%d %H:%M:%S")
		print(f"git -C {str(testing_dir)} add -A")
		run_git_cmd(["git", "-C", str(testing_dir), "add", "-A"])
		print(f"git -C {str(testing_dir)} commit -m '{commitMessage}'")
		run_git_cmd(["git", "-C", str(testing_dir), "commit", "-m", f"mEditor push {commit_time}"])

		# Push changes securely using the SSH environment
		# Note: Ensure your repository remote origin is set to an SSH URL (git@github.com:user/repo.git)
		print(f"git -C {str(testing_dir)} push")
		run_git_cmd(["git", "-C", str(testing_dir), "push", "origin", "main"], custom_env=env_config)
		print(f"Successfully pushed automated updates at {commit_time}!")

	# fix git ownership
	fix_git_ownership()
	# git pull, add, commit, and push
	automate_git_push()


if __name__ == "__main__":
	main()
