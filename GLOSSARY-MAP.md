# Glossary Map

## Contexts

- [Client](./client/GLOSSARY.md): the Plenify app, where the user's financial data lives and is analysed (local-first)
- [Server](./server/GLOSSARY.md): thin backend that serves default categories and talks to bank-data providers

## Relationships

- **Server → Client**: the Server fetches bank data from a provider; the Client turns it into Transactions and stores them locally
- **Client ↔ Server**: shared vocabulary for Transaction, Category and Account
