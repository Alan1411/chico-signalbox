# Contributing

Signalbox is a small project by one person. Bug reports, testing and pull requests are welcome.

## Report a bug

Open an [issue](https://github.com/Alan1411/chico-signalbox/issues) and include:

- your system (Windows, Linux or macOS) and the version shown at the bottom of the app
- what you did, what you expected and what happened
- the error message, if there is one

Remove passwords, API keys and server addresses from logs and screenshots first.

Testing the Linux and macOS apps is especially useful: they are new.

Security problems do not belong in an issue. See [SECURITY.md](SECURITY.md).

## Change the code

1. For anything larger than a small fix, open an issue first.
2. Fork the repo and create a branch for your change.
3. Run `npm test` (Node.js 22.5 or newer). The server has no npm dependencies, please keep it that way.
4. If you changed the desktop app, also run `cargo test` in `windows-app`.
5. Open a pull request and say what you changed and how you tested it.

Contributions are released under the [MIT license](LICENSE).
