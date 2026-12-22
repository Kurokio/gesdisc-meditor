ARG REGISTRY
FROM ${REGISTRY}node

ENV NPM_CONFIG_LOGLEVEL warn
ARG node_env

# Install Python in the Node image
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 python3-pip python3-venv \
    && rm -rf /var/lib/apt/lists/*
# Also install PHP in the Node image
RUN apt-get update && apt-get install -y --no-install-recommends \
    php-cli \
    php-xml \
    php-dom \
    && rm -rf /var/lib/apt/lists/*

RUN mkdir -p /usr/src/app
WORKDIR /usr/src/app

COPY requirements.txt .
RUN python3 -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
RUN /opt/venv/bin/pip install --no-cache-dir -r requirements.txt

COPY package.json package-lock.json ./
COPY ./ ./

# Install latest chrome dev package and fonts to support major charsets (Chinese, Japanese, Arabic, Hebrew, Thai and a few others)
# Note: this installs the necessary libs to make the bundled version of Chrome for Testing that Puppeteer
# installs, work.
RUN apt-get update \
    && apt-get install -y wget gnupg \
    # Create the directory for keyrings
    && mkdir -m 0755 -p /etc/apt/keyrings \
    # Download and save the key (example using a generic URL)
    #&& curl -fsSL https://dl-ssl.google.com/linux/linux_signing_key.pub | gpg --dearmor -o /etc/apt/keyrings/google-keyring.gpg \
    #&& wget -q -O - https://dl-ssl.google.com/linux/linux_signing_key.pub | apt-key add - \
    # Download and install the Google GPG key
    && curl -fsSL https://dl.google.com/linux/linux_signing_key.pub | \
    gpg --dearmor -o /etc/apt/keyrings/google.gpg \
    && chmod 644 /etc/apt/keyrings/google.gpg \
    #&& rm /etc/apt/trusted.gpg.d/google.gpg \
    # Add the Chrome repository
    && echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/google.gpg] https://dl.google.com/linux/chrome/deb/ stable main" | \
    tee /etc/apt/sources.list.d/google-chrome.list \
    #&& echo "deb [signed-by=/etc/apt/keyrings/example-archive-keyring.gpg] http://dl.google.com/linux/chrome/deb/ stable main" | tee /etc/apt/sources.list.d/google.list \
    #&& sh -c 'echo "deb [arch=amd64] http://dl.google.com/linux/chrome/deb/ stable main" >> /etc/apt/sources.list.d/google.list' \
    && apt-get update \
    && apt-get install -y google-chrome-stable fonts-ipafont-gothic fonts-wqy-zenhei fonts-thai-tlwg fonts-kacst-one fonts-freefont-ttf libxss1 \
      --no-install-recommends \
    && rm -rf /var/lib/apt/lists/*

# If running Docker >= 1.13.0 use docker run's --init arg to reap zombie processes, otherwise
# uncomment the following lines to have `dumb-init` as PID 1
ADD https://github.com/Yelp/dumb-init/releases/download/v1.2.2/dumb-init_1.2.2_x86_64 /usr/local/bin/dumb-init
RUN chmod +x /usr/local/bin/dumb-init
ENTRYPOINT ["dumb-init", "--"]

# Uncomment to skip the Chrome for Testing download when installing puppeteer. If you do,
# you'll need to launch puppeteer with:
#     browser.launch({executablePath: 'google-chrome-stable'})
#ENV PUPPETEER_SKIP_DOWNLOAD true

# Install puppeteer so it's available in the container.
#RUN npm init -y &&  \
    #npm i puppeteer
    # Add user so we don't need --no-sandbox.
    # same layer as npm install to keep re-chowned files from using up several hundred MBs more space
    #&& groupadd -r pptruser && useradd -r -g pptruser -G audio,video pptruser \
    #&& mkdir -p /home/pptruser/Downloads \
    #&& chown -R pptruser:pptruser /home/pptruser \
    #&& chown -R pptruser:pptruser /node_modules \
    #&& chown -R pptruser:pptruser /package.json \
    #&& chown -R pptruser:pptruser /package-lock.json

# Run everything after as non-privileged user.
#USER pptruser

#CMD ["google-chrome-stable"]

RUN npm install

CMD if [ "$NODE_ENV" = "production" ]; \
	then \
    npm run prod; \
	else \
    npm run dev; \
	fi
