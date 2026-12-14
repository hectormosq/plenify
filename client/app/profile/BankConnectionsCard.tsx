import Link from "next/link";
import AccountBalanceIcon from "@mui/icons-material/AccountBalance";
import Card from "../components/Card/Card";
import Button from "../components/buttons/Button";

export default function BankConnectionsCard({ className }: { className?: string }) {
  return (
    <Card
      className={className}
      icon={<AccountBalanceIcon color="primary" />}
      title="Bank connections"
      description="Connect your banks so their transactions arrive in Plenify on their own."
    >
      <Button component={Link} href="/bank/connections" variant="outlined">
        Manage bank connections
      </Button>
    </Card>
  );
}
