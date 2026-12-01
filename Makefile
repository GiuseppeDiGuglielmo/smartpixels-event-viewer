# SmartPixels Event Viewer: shortcuts for the npm scripts, plus a background
# web server (start / stop / status). Run `make` for the list.
#
# Settings (on the command line, e.g. `make start PORT=8080 SAMPLE=1`):
#   PORT     server port (default 5173)
#   HOST     server address (default 127.0.0.1; anything else serves the project to the network)
#   SAMPLE   1: serve the 6 example events. Default: the converted data in
#            data/pixelav/ if there is any, otherwise the examples.
#   DATASET  Parquet directory for `make convert`; JOBS its worker count (default 4)

PORT    ?= 5173
HOST    ?= 127.0.0.1
JOBS    ?= 4
DATASET ?=
RUN     := .run
PIDFILE := $(RUN)/server-$(PORT).pid
LOGFILE := $(RUN)/server-$(PORT).log
URL     := http://$(HOST):$(PORT)/

ifeq ($(SAMPLE),1)
  SERVE_FLAGS := --sample
else ifeq ($(wildcard data/pixelav/manifest.json),)
  SERVE_FLAGS := --sample
else
  SERVE_FLAGS :=
endif
DATA_NAME := $(if $(SERVE_FLAGS),the 6 example events,the converted data in data/pixelav/)

# The server's process id, if one started by `make start` is still running on PORT.
running = $(shell test -f $(PIDFILE) && kill -0 $$(cat $(PIDFILE)) 2>/dev/null && cat $(PIDFILE))

.DEFAULT_GOAL := help
.PHONY: help start stop restart status logs serve open test smoke qa tour tour-sample readme-media convert test-converter check-barrel clean

help: ## List the targets
	@echo "SmartPixels Event Viewer"
	@echo
	@awk 'BEGIN {FS = ":.*## "} /^[a-z-]+:.*## / {printf "  make %-15s %s\n", $$1, $$2}' $(MAKEFILE_LIST)
	@echo
	@echo "Settings: PORT=$(PORT) HOST=$(HOST) SAMPLE=1 (examples only) DATASET=<dir> JOBS=$(JOBS)"

# ---------------------------------------------------------------- web server
start: ## Start the viewer in the background
	@mkdir -p $(RUN)
	@if [ -n "$(running)" ]; then echo "Already running (pid $(running)): $(URL)"; exit 0; fi; \
	nohup node scripts/dev-server.mjs $(SERVE_FLAGS) > $(LOGFILE) 2>&1 & echo $$! > $(PIDFILE); \
	for i in 1 2 3 4 5 6 7 8 9 10; do \
	  if grep -q "^SmartPixels Event Viewer" $(LOGFILE) 2>/dev/null; then break; fi; \
	  if ! kill -0 $$(cat $(PIDFILE)) 2>/dev/null; then break; fi; sleep 0.3; \
	done; \
	if kill -0 $$(cat $(PIDFILE)) 2>/dev/null; then \
	  echo "Started (pid $$(cat $(PIDFILE))), serving $(DATA_NAME): $(URL)"; \
	  echo "Stop it with: make stop$(if $(filter-out 5173,$(PORT)), PORT=$(PORT))"; \
	else \
	  rm -f $(PIDFILE); \
	  if grep -q EADDRINUSE $(LOGFILE); then echo "Port $(PORT) is already in use. Try: make start PORT=$$(( $(PORT) + 1 ))"; \
	  else echo "The server did not start; its log ($(LOGFILE)):"; cat $(LOGFILE); fi; exit 1; \
	fi
start: export PORT := $(PORT)
start: export HOST := $(HOST)

stop: ## Stop the background viewer
	@if [ -n "$(running)" ]; then kill $(running) && \
	  for i in 1 2 3 4 5 6 7 8 9 10; do kill -0 $(running) 2>/dev/null || break; sleep 0.2; done; \
	  echo "Stopped (pid $(running))."; \
	else echo "No viewer started by make is running on port $(PORT)."; fi
	@rm -f $(PIDFILE)

restart: stop start ## Stop, then start the viewer

status: ## Is the background viewer running?
	@if [ -n "$(running)" ]; then echo "Running (pid $(running)): $(URL)  log: $(LOGFILE)"; \
	else echo "Not running on port $(PORT)."; fi

logs: ## Show the background viewer's log
	@if [ -f $(LOGFILE) ]; then cat $(LOGFILE); else echo "No log for port $(PORT)."; fi

serve: ## Run the viewer in the foreground (Ctrl+C stops it)
	PORT=$(PORT) HOST=$(HOST) node scripts/dev-server.mjs $(SERVE_FLAGS)

open: start ## Start the viewer if needed and open it in the browser
	@xdg-open $(URL) >/dev/null 2>&1 || open $(URL) >/dev/null 2>&1 || echo "Open $(URL)"

# ---------------------------------------------------------------- checks
test: ## Run the JavaScript tests (no dataset needed)
	npm test

smoke: ## Headless browser smoke test of all views (Chrome, Node 22+)
	npm run test:smoke

qa: ## Headless browser check with screenshots of the running viewer into qa-out/
	npm run qa:browser -- $(URL) qa-out

test-converter: ## Test the Parquet converter (Python, requirements.txt)
	npm run test:converter

check-barrel: ## Recompute the dataset evidence for the barrel conventions
	npm run check:barrel -- $(SERVE_FLAGS)

# ---------------------------------------------------------------- data and media
convert: ## Convert the Parquet dataset: make convert DATASET=/path/to/parquets
	@if [ -z "$(DATASET)" ]; then echo "Give the dataset directory: make convert DATASET=/path/to/parquets"; exit 2; fi
	npm run convert:pixelav -- $(DATASET) --jobs $(JOBS)

tour: ## Record the guided tour to tour.mp4 (Chrome, ffmpeg, Node 22+)
	npm run record:tour -- $(SERVE_FLAGS)

readme-media: tour ## Record the tour, then rebuild the README preview (assets/tour.webp, assets/tour.mp4)
	ffmpeg -loglevel error -y -i tour.mp4 -vf scale=1280:720:flags=lanczos -c:v libx264 -preset slow -crf 26 \
	  -pix_fmt yuv420p -movflags +faststart -an assets/tour.mp4
	ffmpeg -loglevel error -y -i tour.mp4 -vf "fps=10,scale=960:540:flags=lanczos" -c:v libwebp_anim -q:v 80 \
	  -compression_level 6 -preset picture -loop 0 assets/tour.webp
	@ls -l assets/tour.mp4 assets/tour.webp

clean: stop ## Stop the viewer and remove its pid and log files, and qa-out/
	rm -rf $(RUN) qa-out
