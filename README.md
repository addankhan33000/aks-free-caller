name: Extract AKS Project

on:
  workflow_dispatch:

permissions:
  contents: write

jobs:
  extract:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Extract project ZIP
        run: |
          mkdir -p /tmp/aks
          unzip -q AKS-Free-Caller-Final-Source.zip -d /tmp/aks
          cp -a /tmp/aks/aksproj/. .
          rm -f AKS-Free-Caller-Final-Source.zip

      - name: Commit project files
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git add -A
          git commit -m "Extract AKS project"
          git push
