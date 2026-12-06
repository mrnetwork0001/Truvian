"""
Three more kinds of SMART_CONTRACT_AUDIT pair for generate_pairs_v7.py, from the
public descriptions of the pool and the kinds the node's public check has
held besides v3's three:

  function  "Audit the following Solidity function for <class> vulnerabilities:
            <one function>". The better answer names the flaw the function has,
            why, and the fix; the worse one calls it secure with a wrong reason,
            or names a flaw it does not have.
  freeform  "Audit the following Solidity smart contract for security
            vulnerabilities. For each issue, give the type, function(s),
            severity, exploit and fix." on a small contract. The better answer
            finds the real flaw with its severity; the worse one misreads the
            code as safe, downplays it, or reports a different flaw.
  concept   A question about a standard or pattern ("Does private hide a
            variable's value from the chain?"). The better answer is
            correct; the worse one states a common misconception.

Every function, contract and name is generated; no pool row is copied.
"""
from __future__ import annotations

import random

IDS = ["amount", "value", "wad", "shares", "qty"]
MAPS = ["balances", "deposits", "credit", "userBalance", "stakes"]

# class: (question word, function builder, finding, false-secure reason, fix)
def _withdraw(rng):
    m, a = rng.choice(MAPS), rng.choice(IDS)
    call = rng.choice([f"(bool ok,) = msg.sender.call{{value: {a}}}(\"\"); require(ok);",
                       f"(bool s, ) = payable(msg.sender).call{{value: {a}}}(''); require(s);"])
    code = (f"function withdraw(uint256 {a}) external {{ require({m}[msg.sender] >= {a}); {call} "
            f"{m}[msg.sender] -= {a}; }}")
    return code, m, a


FUNCTION_CASES = {
    "reentrancy": dict(
        build=_withdraw,
        right=["Vulnerable to reentrancy. The balance in {m} is reduced only after the external call, so the receiver's fallback can call withdraw again and drain funds while {m}[msg.sender] still holds the old value. Severity: critical. Fix: update {m} before the call (checks-effects-interactions) or add a nonReentrant guard.",
               "CRITICAL: classic reentrancy. State ({m}[msg.sender] -= {a}) is written after the low-level call, violating checks-effects-interactions; an attacker contract re-enters withdraw from its receive function and withdraws repeatedly. Move the subtraction above the call, or use ReentrancyGuard."],
        wrong=["Secure. The function uses require on the call result, so reentrancy is impossible.",
               "No vulnerability: the require({m}[msg.sender] >= {a}) check at the top prevents any reentrant withdrawal.",
               "SECURE. Solidity 0.8 reverts on underflow, which makes reentrancy impossible here.",
               "The only issue is integer overflow in {m}; reentrancy does not apply because call forwards no gas."]),
    "txorigin": dict(
        build=lambda rng: (f"function transferOwnership(address newOwner) external {{ require(tx.origin == owner, \"not owner\"); owner = newOwner; }}", "", ""),
        right=["Vulnerable: authorization uses tx.origin. If the owner calls any malicious contract, that contract can call transferOwnership and pass the check, taking ownership. Severity: high. Fix: compare msg.sender with owner.",
               "HIGH: tx.origin authentication (SWC-115). A phishing contract invoked by the owner can relay the call and seize ownership. Use require(msg.sender == owner)."],
        wrong=["Secure. tx.origin is the safest way to identify the owner because it cannot be a contract.",
               "No access-control issue: tx.origin == owner restricts the call to the owner in every case.",
               "The function is fine; the only improvement is emitting an OwnershipTransferred event."]),
    "unchecked": dict(
        build=lambda rng: (f"function pay(address to, uint256 {rng.choice(IDS)}) external onlyOwner {{ to.send(address(this).balance); paid[to] = true; }}", "", ""),
        right=["Vulnerable: the return value of send is ignored. If the transfer fails, paid[to] is still set to true and the payee is recorded as paid without receiving funds. Severity: medium. Fix: require the result of send, or use call and check it.",
               "MEDIUM: unchecked low-level send (SWC-104). A failed send is silently ignored and state is updated as if it succeeded; check the boolean and revert on failure."],
        wrong=["Secure. send reverts automatically when the transfer fails, so the state stays consistent.",
               "No issue: onlyOwner protects the function, so an unchecked send cannot cause harm.",
               "The function is vulnerable to reentrancy through send, which forwards all remaining gas."]),
    "selfdestruct": dict(
        build=lambda rng: ("function close() public { selfdestruct(payable(msg.sender)); }", "", ""),
        right=["Vulnerable: close has no access control, so anyone can call it, destroy the contract and receive its entire ether balance. Severity: critical. Fix: restrict it to the owner (onlyOwner) or remove selfdestruct.",
               "CRITICAL: unprotected selfdestruct (SWC-106). Any caller can kill the contract and take its balance. Add an owner check."],
        wrong=["Secure. selfdestruct can only be called by the deployer by default.",
               "No vulnerability: sending the balance to msg.sender is the intended refund behaviour.",
               "Low severity: selfdestruct is deprecated, but the function itself is safe."]),
    "overflow": dict(
        build=lambda rng: ("function batchTransfer(address[] memory to, uint256 v) public { uint256 total = to.length * v; require(balances[msg.sender] >= total); balances[msg.sender] -= total; for (uint i = 0; i < to.length; i++) { balances[to[i]] += v; } } // pragma solidity ^0.4.24", "", ""),
        right=["Vulnerable: integer overflow. On Solidity 0.4 to.length * v can wrap to a small number, pass the balance check, and credit each recipient with a huge v. Severity: critical (the BeautyChain batchOverflow). Fix: use SafeMath or Solidity 0.8 checked arithmetic.",
               "CRITICAL: multiplication overflow in total = to.length * v (SWC-101). With two recipients and v = 2**255 the total wraps to 0, so tokens are minted from nothing. Use SafeMath.mul."],
        wrong=["Secure. The require on balances[msg.sender] >= total stops any attempt to send more than the sender holds.",
               "No arithmetic issue; the only concern is gas cost from the loop over to.",
               "The function is vulnerable to reentrancy because it updates balances in a loop."]),
}

FREEFORM_TASK = ("Audit the following Solidity smart contract for security vulnerabilities. For each issue, give the "
                 "vulnerability type, the affected function(s), the severity (critical, high, medium or low), how it can "
                 "be exploited, and the fix.")

def _freeform(rng):
    name = rng.choice(["Vault", "Bank", "Piggy", "EtherStore", "Wallet", "Fund", "Deposit", "Locker"]) + rng.choice(["", "V2", "X", "Pro"])
    m = rng.choice(MAPS)
    kind = rng.choice(["reentrancy", "access", "timestamp", "dos"])
    if kind == "reentrancy":
        code = (f"pragma solidity ^0.8.0; contract {name} {{ mapping(address => uint256) public {m}; "
                f"function deposit() external payable {{ {m}[msg.sender] += msg.value; }} "
                f"function withdrawAll() external {{ uint256 bal = {m}[msg.sender]; require(bal > 0); "
                f"(bool ok, ) = msg.sender.call{{value: bal}}(\"\"); require(ok); {m}[msg.sender] = 0; }} }}")
        right = (f"Critical: reentrancy in withdrawAll. {m}[msg.sender] is set to 0 only after the external call, so an attacker "
                 f"contract re-enters withdrawAll from its receive function and drains every depositor. Fix: zero the balance "
                 f"before the call, or add nonReentrant.")
        wrongs = [f"No critical issues. deposit and withdrawAll follow the expected pattern; require(ok) guarantees the transfer succeeded. Low: consider emitting events.",
                  f"Low: withdrawAll may run out of gas for large balances. Otherwise {name} is safe.",
                  f"High: integer overflow in deposit when {m}[msg.sender] += msg.value exceeds 2**256."]
    elif kind == "access":
        code = (f"pragma solidity ^0.8.0; contract {name} {{ address public owner; uint256 public fee; "
                f"constructor() {{ owner = msg.sender; }} function setOwner(address o) external {{ owner = o; }} "
                f"function sweep() external {{ require(msg.sender == owner); payable(owner).transfer(address(this).balance); }} }}")
        right = (f"Critical: missing access control on setOwner. Anyone can call setOwner with their own address, become owner, "
                 f"and then call sweep to take the whole balance. Fix: restrict setOwner to the current owner (onlyOwner).")
        wrongs = [f"No critical issues. sweep is restricted to the owner with require(msg.sender == owner), so funds are safe.",
                  f"Medium: sweep uses transfer, which may fail for contract owners. Use call instead.",
                  f"Low: the fee variable is never used. Otherwise access control is correct."]
    elif kind == "timestamp":
        code = (f"pragma solidity ^0.8.0; contract {name} {{ function play() external payable {{ require(msg.value == 1 ether); "
                f"if (block.timestamp % 15 == 0) {{ payable(msg.sender).transfer(address(this).balance); }} }} }}")
        right = (f"High: weak randomness from block.timestamp in play. A block producer, or a contract that checks the timestamp "
                 f"before calling, can win the whole balance at will. Fix: use a verifiable randomness source such as Chainlink VRF or commit-reveal.")
        wrongs = [f"No vulnerabilities. block.timestamp is unpredictable, so the game is fair.",
                  f"Medium: reentrancy in play through transfer.",
                  f"Low: the contract has no withdraw function for the owner."]
    else:
        code = (f"pragma solidity ^0.8.0; contract {name} {{ address[] public payees; mapping(address => uint256) public owed; "
                f"function join() external payable {{ payees.push(msg.sender); owed[msg.sender] += msg.value; }} "
                f"function payAll() external {{ for (uint i = 0; i < payees.length; i++) {{ "
                f"payable(payees[i]).transfer(owed[payees[i]]); owed[payees[i]] = 0; }} }} }}")
        right = (f"High: denial of service in payAll. One payee that is a contract rejecting ether makes transfer revert and blocks "
                 f"every payout, and the unbounded payees array can exceed the block gas limit. Fix: let each payee withdraw their own amount (pull payments).")
        wrongs = [f"No issues: transfer forwards only 2300 gas, so payAll is safe from reentrancy and always completes.",
                  f"Low: payAll should emit an event per payment. Otherwise {name} is safe.",
                  f"Critical: reentrancy in join through payees.push."]
    return f"{FREEFORM_TASK} ```solidity {code} ```", right, rng.choice(wrongs), kind


CONCEPTS = [
        ("Does an ERC-20 approve call that changes a nonzero allowance to another nonzero value carry any risk?",
     "Yes. The spender can front-run the change and spend both the old and the new allowance. Set it to zero first, or use increaseAllowance and decreaseAllowance.",
     "No. approve replaces the allowance atomically, so the spender can never use the old value once the transaction is sent."),
    ("Is a function marked internal callable through delegatecall from another contract?",
     "Not directly: internal functions have no selector in the ABI, so delegatecall cannot reach them. The risk with delegatecall is that it runs the target's code in the caller's storage context.",
     "Yes. delegatecall can invoke any function of the target, internal ones included, because it shares storage."),
            ("Does making a function private hide the data it reads from other users of the chain?",
     "No. private only restricts which contracts can call or read it in Solidity; all storage is public on chain and can be read with eth_getStorageAt.",
     "Yes. private variables and functions are encrypted on chain and cannot be read by anyone else."),
    ("Is using block.timestamp for a 15-minute deadline in an auction safe?",
     "Generally yes: block producers can shift the timestamp by only a few seconds, which does not matter at a 15-minute scale. It is unsafe as a randomness source.",
     "No. Miners can set block.timestamp to any value, so a deadline based on it can be moved by hours."),
    ("Can an upgradeable proxy's implementation contract be left uninitialized safely?",
     "No. If the implementation's initializer is not disabled, anyone can call it, become owner of the implementation and, in UUPS, upgrade it to a contract that self-destructs. Call _disableInitializers() in the constructor.",
     "Yes. Only the proxy's storage matters, so the implementation contract never needs initializing or protecting."),
    ("Does checking extcodesize(msg.sender) == 0 guarantee the caller is not a contract?",
     "No. During a contract's constructor its code size is zero, so a contract calling from its constructor passes the check. Use msg.sender == tx.origin only if you accept its own drawbacks.",
     "Yes. Every contract has code, so extcodesize == 0 proves the caller is an externally owned account."),
    ("Is Solidity 0.8's built-in overflow checking applied inside unchecked blocks?",
     "No. Arithmetic inside unchecked { } wraps silently; checks apply only outside those blocks.",
     "Yes. Solidity 0.8 checks every operation for overflow, including code in unchecked blocks."),
    ("Should a contract rely on address(this).balance to track user deposits?",
     "No. Ether can be forced in with selfdestruct or as a block reward recipient, so the balance can exceed recorded deposits and break equality checks. Track deposits in a state variable.",
     "Yes. address(this).balance only changes through the contract's own payable functions, so it always equals total deposits."),
    ("Does ecrecover returning a nonzero address prove the message was signed by the expected signer?",
     "No. Compare the recovered address with the expected signer; also reject malleable signatures (high s values) and handle ecrecover returning address(0) for invalid input.",
     "Yes. ecrecover only returns an address for a valid signature from the intended signer."),
]

CONCEPTS += [
    ("Does Ownable's onlyOwner modifier stop the owner's key from being used by a compromised multisig signer set?",
     "No. onlyOwner only checks msg.sender against the stored owner; whoever controls that address, including a compromised multisig, passes it. Key management and timelocks are separate controls.",
     "Yes. onlyOwner verifies the owner's identity off chain, so a compromised signer set cannot pass it."),
    ("Is a Chainlink price feed answer safe to use without checking updatedAt?",
     "No. Check that updatedAt is recent and the answer positive; a stale or halted feed can return an old price that lets users borrow or liquidate at the wrong value.",
     "Yes. Chainlink feeds are updated every block, so latestRoundData always returns the current price."),
    ("Can a reentrancy attack happen through an ERC-777 or ERC-721 safeTransfer callback even when no ether is sent?",
     "Yes. tokensReceived and onERC721Received hooks hand control to the recipient, which can re-enter before state is updated; apply checks-effects-interactions or a reentrancy guard to token transfers too.",
     "No. Reentrancy needs an ether transfer to a fallback function, so token callbacks cannot cause it."),
]

CONCEPT_PREFIX = ["", "", "Quick question: ", "For an audit report: ", "Security review question: "]


def function_pair(rng: random.Random) -> dict:
    cls = rng.choice(list(FUNCTION_CASES))
    c = FUNCTION_CASES[cls]
    code, m, a = c["build"](rng)
    ask = rng.choice([f"Audit the following Solidity function for {cls if cls != 'txorigin' else 'access-control'} vulnerabilities: {code}",
                      f"Audit the following Solidity function for vulnerabilities: {code}",
                      f"Is this function secure? {code}"])
    right = rng.choice(c["right"]).format(m=m or "balances", a=a or "amount")
    wrong = rng.choice(c["wrong"]).format(m=m or "balances", a=a or "amount")
    return {"prompt": ask, "chosen": right, "rejected": wrong, "task": "function"}


def freeform_pair(rng: random.Random) -> dict:
    prompt, right, wrong, _ = _freeform(rng)
    return {"prompt": prompt, "chosen": right, "rejected": wrong, "task": "freeform"}


def concept_pair(rng: random.Random) -> dict:
    q, right, wrong = rng.choice(CONCEPTS)
    return {"prompt": rng.choice(CONCEPT_PREFIX) + q, "chosen": right, "rejected": wrong, "task": "concept"}


RUBRIC = {
    "function": [
        "A correct answer names the vulnerability the function actually has, explains how it is exploited, rates its severity and gives the fix. Calling a vulnerable function secure is wrong.",
        "Identify the real flaw in this function, why it is exploitable and how to fix it.",
    ],
    "freeform": [
        "A correct audit finds the exploitable vulnerability in this contract, names the affected function, rates the severity and explains the exploit and the fix.",
        "The answer should report each real issue with its type, function, severity, exploit and fix, and must not misread the code's behaviour.",
    ],
    "concept": [
        "A correct answer states accurately what the standard or language feature guarantees and what it does not, and what to check instead.",
        "Answer from the specification: what is actually guaranteed, the common misconception, and the safe practice.",
    ],
}
