ARG REGISTRY
FROM ${REGISTRY}node:20-slim

ENV NPM_CONFIG_LOGLEVEL warn
ARG node_env

# Install Python in the Node image
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-pip python3-venv \
    git openssh-client \
    && rm -rf /var/lib/apt/lists/*

# Create a secure .ssh directory and pre-authorize GitHub
# This stops SSH from throwing an interactive "trust this host" prompt inside the container
RUN mkdir -p -m 0700 /root/.ssh && ssh-keyscan github.com >> /root/.ssh/known_hosts

RUN mkdir -p /usr/src/app
WORKDIR /usr/src/app

COPY requirements.txt .
RUN python3 -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
RUN pip3 install --no-cache-dir -r requirements.txt

# Copy your Node.js application files
COPY package.json package-lock.json ./
RUN npm install
COPY ./ ./

CMD if [ "$NODE_ENV" = "production" ]; \
	then \
    npm run prod; \
	else \
    npm run dev; \
	fi
