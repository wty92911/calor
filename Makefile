.PHONY: web release check test demo

web:
	cd web && pnpm install && pnpm typecheck && pnpm build

check: web
	cargo fmt --all -- --check
	cargo clippy --workspace --all-targets -- -D warnings
	cargo test --workspace
	cantus check --strict

test:
	cargo test --workspace

release: web
	cargo build --release -p cal-server

demo: release
	./target/release/calor serve --demo --data-dir /tmp/calor-demo
